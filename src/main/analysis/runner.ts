import { app, BrowserWindow } from 'electron'
import type { AnalysisStatus, SaveDefinitionResult, TryEvent } from '../../shared/analysis'
import { validateDefinition, type Definition } from '../../shared/schema'
import { IPC } from '../../shared/types'
import { listAccounts } from '../accounts/store'
import { appDatabase } from '../db/app'
import { getInstalledModel } from '../models/store'
import { settle } from './belonging'
import { compileDefinition, type CompiledDefinition } from './compile'
import { holdModel } from './model'
import { runAnalysis } from './queue'
import { AnalysisStore, messageKey } from './store'

// Keeps the background analysis going and is the one place where what the
// model is asked can change. Changing it and deleting the answers given so far
// happen together here, so no answer is ever shown under a question it was not
// given to.

/** At most this often, the window is told about progress. */
const PROGRESS_INTERVAL_MS = 250
/** While mail is arriving, how often to check whether analysis should be started. */
const WAKE_INTERVAL_MS = 30_000
/** The speed shown is the average over this many of the latest messages. */
const SPEED_WINDOW = 30
/** A draft is tried on at most this many messages. */
const MAX_TRY_MESSAGES = 10
/** How many of the newest messages are looked through for ones the draft would ask about. */
const TRY_CANDIDATES = 80

let analysisStore: AnalysisStore | null = null

export function store(): AnalysisStore {
  analysisStore ??= new AnalysisStore(appDatabase())
  return analysisStore
}

let compiledNow: CompiledDefinition | null = null

/** The definition in use, with its prompt and grammar ready. */
export function compiled(): CompiledDefinition {
  compiledNow ??= compileDefinition(store().loadDefinition())
  return compiledNow
}

export function currentDefinition(): Definition {
  return compiled().definition
}

/** Whether the stored answers are those of these questions and the installed model. */
function belonging(fingerprint: string): ReturnType<typeof settle> {
  return settle(store().answersFingerprint(), fingerprint, getInstalledModel()?.id ?? null)
}

/** The run in flight, if any. Aborting it is how analysis is paused. */
let running: AbortController | null = null
/** A draft being tried on a few messages; background analysis waits for it. */
let trying: AbortController | null = null
/** Why the last run stopped by itself. */
let lastError: string | null = null
/** Something to tell the person once. */
let notice: string | null = null
/** How long the model took on the latest messages, in ms. */
const timings: number[] = []

export function status(): AnalysisStatus {
  const average =
    timings.length > 0 ? timings.reduce((sum, ms) => sum + ms, 0) / timings.length / 1000 : null
  return {
    running: running !== null,
    paused: store().isPaused(),
    error: lastError,
    ...store().counts(),
    tallies: store().tallies(currentDefinition().display.tallies),
    secondsPerMessage: average,
    notice
  }
}

function everyWindow(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

export function broadcast(): void {
  everyWindow(IPC.analysisProgress, status())
}

export function dismissNotice(): void {
  notice = null
  broadcast()
}

/**
 * Makes sure the stored answers are those of the current definition and model,
 * deleting them when they are not: the app was updated and asks differently, or
 * the model was changed. Stops a run in flight first. Returns how many answers
 * were deleted.
 */
export function settleAnswers(): number {
  const { key, action } = belonging(compiled().fingerprint)
  if (action === 'keep') return 0
  if (action === 'adopt') {
    store().adoptFingerprint(key)
    return 0
  }
  stopRun()
  const had = store().counts().analyzed
  store().deleteAnswers(key)
  return had
}

/** Called once at startup, before any analysis. */
export function checkAnswersAtStartup(): void {
  const deleted = settleAnswers()
  if (deleted > 0) {
    notice =
      `The questions or the model are not the ones the stored answers were given to, ` +
      `so the answers for ${deleted.toLocaleString('en-US')} messages were deleted. ` +
      `The mail is being analyzed again.`
  }
}

/** Stops the run in flight at once. Whatever it was asking is not stored. */
function stopRun(): void {
  running?.abort()
  // Cleared here and not when the run winds down, so a new run can start right away.
  running = null
  timings.length = 0
}

/** Starts working through unanalyzed mail in the background, if there is any. Returns at once. */
export function startAnalysis(): void {
  if (running || trying || store().isPaused()) return
  if (store().pendingIds(1).length === 0) return
  const model = holdModel()
  if (!model) return

  const controller = new AbortController()
  running = controller
  lastError = null
  timings.length = 0

  let lastBroadcast = 0
  const onProgress = (modelMs: number | null): void => {
    if (modelMs !== null) {
      timings.push(modelMs)
      if (timings.length > SPEED_WINDOW) timings.shift()
    }
    const now = Date.now()
    if (now - lastBroadcast < PROGRESS_INTERVAL_MS) return
    lastBroadcast = now
    broadcast()
  }

  void runAnalysis({
    store: store(),
    compiled: compiled(),
    modelId: model.modelId,
    ask: (prompt, format, signal) => model.engine.ask(prompt, format, signal),
    ownerEmail: (accountId) =>
      listAccounts().find((account) => account.id === accountId)?.email ?? null,
    signal: controller.signal,
    onProgress
  })
    .catch((err: unknown) => {
      // Aborting is how pausing stops the run; not a failure.
      if (controller.signal.aborted) return
      console.error('Mail analysis stopped:', err)
      lastError = err instanceof Error ? err.message : 'Something went wrong.'
    })
    .finally(() => {
      model.release()
      if (running === controller) running = null
      broadcast()
    })

  broadcast()
}

let lastWake = 0

/**
 * Tells analysis that mail has been downloaded. Called often while a download
 * runs, so unless `now` is set it only looks every so often.
 */
export function mailArrived(now = false): void {
  if (running) return
  const time = Date.now()
  if (!now && time - lastWake < WAKE_INTERVAL_MS) return
  lastWake = time
  startAnalysis()
}

/**
 * Stored mail is about to be deleted. Stops the run and any try in flight, so
 * no answer is written about a message that is no longer there.
 */
export function stopForMailRemoval(): void {
  stopRun()
  cancelTry()
  lastError = null
}

export function pauseAnalysis(): void {
  store().setPaused(true)
  stopRun()
  broadcast()
}

export function resumeAnalysis(): void {
  store().setPaused(false)
  lastError = null
  startAnalysis()
  broadcast()
}

/**
 * The model in use was changed. Answers given by another model are deleted;
 * the person was warned before the change was made.
 */
export function modelChanged(): void {
  settleAnswers()
  lastError = null
  startAnalysis()
  broadcast()
}

// ---- changing what is asked

/**
 * Stores a new definition. When it alters what the model is asked, every
 * answer given so far is deleted with it and analysis starts over; that only
 * happens when `confirmDelete` says the person has agreed to it.
 */
export function saveDefinition(raw: unknown, confirmDelete: boolean): SaveDefinitionResult {
  const result = validateDefinition(raw)
  if (!result.ok) return { ok: false, reason: 'invalid', errors: result.errors }
  try {
    const next = compileDefinition(result.definition)
    const { key, action } = belonging(next.fingerprint)
    const deletes = action === 'delete'
    if (deletes && !confirmDelete && store().counts().analyzed > 0) {
      return { ok: false, reason: 'needs_confirmation' }
    }

    // Nothing may be asked under the old questions from here on, and an answer
    // on its way back from the model must not land among the new ones.
    if (deletes) stopRun()
    if (action === 'adopt') store().adoptFingerprint(key)
    const deleted = store().saveDefinition(next.definition, key)
    compiledNow = next
    lastError = null
    everyWindow(IPC.definitionChanged, next.definition)
    if (deleted) startAnalysis()
    broadcast()
    return { ok: true, definition: next.definition, deletedAnswers: deleted }
  } catch (err) {
    console.error('Could not save the definition:', err)
    return {
      ok: false,
      reason: 'failed',
      message: err instanceof Error ? err.message : 'Something went wrong.'
    }
  }
}

// ---- trying a draft

let nextTryId = 1

/**
 * Asks a draft's questions about a few of the newest messages and reports each
 * answer as it comes, next to the answers stored now. Nothing is stored.
 * Background analysis waits meanwhile: there is one model.
 */
export function tryDefinition(raw: unknown, send: (event: TryEvent) => void): number {
  const id = nextTryId++
  // Started after this returns, so the window knows the id before any result arrives.
  setImmediate(() => void runTry(id, raw, send))
  return id
}

export function cancelTry(): void {
  trying?.abort()
}

async function runTry(id: number, raw: unknown, send: (event: TryEvent) => void): Promise<void> {
  const result = validateDefinition(raw)
  if (!result.ok) {
    send({ id, type: 'error', message: result.errors[0]?.message ?? 'The questions are not valid.' })
    return
  }
  if (trying) {
    send({ id, type: 'error', message: 'Another try is still running.' })
    return
  }
  const model = holdModel()
  if (!model) {
    send({ id, type: 'error', message: 'No model is installed.' })
    return
  }

  const controller = new AbortController()
  trying = controller
  stopRun()
  broadcast()

  try {
    const draft = compileDefinition(result.definition)
    const accounts = listAccounts()
    let asked = 0
    for (const key of store().newestIds(TRY_CANDIDATES)) {
      if (asked >= MAX_TRY_MESSAGES) break
      controller.signal.throwIfAborted()
      const owner = accounts.find((account) => account.id === key.accountId)?.email
      const message = owner ? store().loadMessage(key.accountId, key.id) : null
      if (!owner || !message || draft.skipReason(message)) continue
      asked++

      const reply = await model.engine.ask(
        draft.buildPrompt(message, owner),
        draft.format,
        controller.signal
      )
      const stored = store().answersFor([key], currentDefinition())
      send({
        id,
        type: 'result',
        message: { accountId: key.accountId, id: key.id, from: message.from, subject: message.subject },
        answers: draft.parse(reply.text, message.internalDate),
        stored: stored.get(messageKey(key.accountId, key.id)) ?? null,
        seconds: reply.ms / 1000
      })
    }
    send(
      asked === 0
        ? { id, type: 'error', message: 'There is no downloaded mail to try the questions on yet.' }
        : { id, type: 'done' }
    )
  } catch (err) {
    // Stopping a try is not a failure; what arrived so far stands.
    if (controller.signal.aborted) send({ id, type: 'done' })
    else send({ id, type: 'error', message: err instanceof Error ? err.message : 'Failed.' })
  } finally {
    model.release()
    trying = null
    startAnalysis()
    broadcast()
  }
}

app.on('before-quit', () => {
  running?.abort()
  trying?.abort()
})
