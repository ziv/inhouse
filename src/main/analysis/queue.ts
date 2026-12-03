import type { AnswerFormat, CompiledDefinition } from './compile'
import type { Prompt } from './prompt'
import type { AnalysisStore } from './store'

// Imports nothing from Electron and does not know how the model is run, so it
// can be exercised with plain Node and a stand-in for the model.

/** The model cannot be used at all, so there is no point going on to the next message. */
export class ModelUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ModelUnavailableError'
  }
}

/** The process running the model died while it was answering. */
export class ModelCrashedError extends Error {
  constructor(message = 'The model stopped unexpectedly.') {
    super(message)
    this.name = 'ModelCrashedError'
  }
}

export interface AnalysisRunOptions {
  store: AnalysisStore
  /** What is asked, and how the answer is held to it and read back. */
  compiled: CompiledDefinition
  /** Id of the model in use, recorded next to every answer. */
  modelId: string
  /** Asks the model; resolves with its raw answer and how long it took. */
  ask: (
    prompt: Prompt,
    format: AnswerFormat,
    signal: AbortSignal
  ) => Promise<{ text: string; ms: number }>
  /** The address of a connected mailbox, or null once it has been disconnected. */
  ownerEmail: (accountId: string) => string | null
  signal: AbortSignal
  /** Called after each message, with the model's time when it was asked. */
  onProgress?: (modelMs: number | null) => void
  now?: () => number
}

/** How many messages are picked up at a time. Small, so newly arrived mail is seen soon. */
const BATCH = 20
/** A model that dies this many times in a row is not going to get better by itself. */
const MAX_CRASHES_IN_A_ROW = 3

/**
 * Works through every downloaded message that has no answer yet, newest first,
 * and returns when none is left. Safe to stop at any point and start again:
 * each answer is stored as soon as it arrives.
 */
export async function runAnalysis(options: AnalysisRunOptions): Promise<void> {
  const { store, compiled, modelId, ask, ownerEmail, signal, onProgress } = options
  const now = options.now ?? Date.now
  let crashes = 0

  for (;;) {
    signal.throwIfAborted()
    const batch = store.pendingIds(BATCH)
    if (batch.length === 0) return

    let recorded = 0
    for (const { accountId, id } of batch) {
      signal.throwIfAborted()
      const owner = ownerEmail(accountId)
      const message = owner === null ? null : store.loadMessage(accountId, id)
      // The mailbox was disconnected since the batch was picked; its mail is being deleted.
      if (owner === null || message === null) continue
      recorded++

      const skip = compiled.skipReason(message)
      if (skip) {
        store.saveSkipped(accountId, id, now(), skip)
        onProgress?.(null)
        continue
      }

      const run = { modelId, now: now() }
      let reply: { text: string; ms: number }
      try {
        reply = await ask(compiled.buildPrompt(message, owner), compiled.format, signal)
        crashes = 0
      } catch (err) {
        signal.throwIfAborted()
        if (err instanceof ModelUnavailableError) throw err
        if (err instanceof ModelCrashedError && ++crashes >= MAX_CRASHES_IN_A_ROW) {
          throw new ModelUnavailableError('The model keeps stopping unexpectedly.')
        }
        // One message the model chokes on must not hold up all the others.
        store.saveFailed(accountId, id, run, err instanceof Error ? err.message : 'failed')
        onProgress?.(null)
        continue
      }
      signal.throwIfAborted()

      const answer = compiled.parse(reply.text, message.internalDate)
      if (answer) {
        store.saveDone(accountId, id, { ...run, now: now(), durationMs: reply.ms }, answer)
      } else {
        store.saveFailed(accountId, id, run, 'The answer was incomplete.')
      }
      onProgress?.(reply.ms)
    }
    // Nothing in the batch could be dealt with, so asking for it again would never end.
    if (recorded === 0) return
  }
}
