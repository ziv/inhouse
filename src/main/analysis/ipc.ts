import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import type { AnalysisStatus, AnalyzedMessage } from '../../shared/analysis'
import { IPC } from '../../shared/types'
import { listAccounts } from '../accounts/store'
import { appDatabase } from '../db/app'
import { findCatalogModel } from '../models/catalog'
import { getInstalledModel, modelPath } from '../models/store'
import { ModelEngine } from './engine'
import { PROMPT_VERSION } from './prompt'
import { runAnalysis } from './queue'
import { AnalysisStore } from './store'

/** At most this often, the window is told about progress. */
const PROGRESS_INTERVAL_MS = 250
/** While mail is arriving, how often to check whether analysis should be started. */
const WAKE_INTERVAL_MS = 30_000
/** The speed shown is the average over this many of the latest messages. */
const SPEED_WINDOW = 30
const RECENT_LIMIT = 30

let analysisStore: AnalysisStore | null = null

function store(): AnalysisStore {
  analysisStore ??= new AnalysisStore(appDatabase())
  return analysisStore
}

/** The run in flight, if any. Aborting it is how analysis is paused. */
let running: AbortController | null = null
/** Why the last run stopped by itself. */
let lastError: string | null = null
/** How long the model took on the latest messages, in ms. */
const timings: number[] = []

function status(): AnalysisStatus {
  const average =
    timings.length > 0 ? timings.reduce((sum, ms) => sum + ms, 0) / timings.length / 1000 : null
  return {
    running: running !== null,
    paused: store().isPaused(),
    error: lastError,
    ...store().tally(PROMPT_VERSION),
    secondsPerMessage: average
  }
}

function broadcast(): void {
  const current = status()
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.analysisProgress, current)
  }
}

/** Starts working through unanalyzed mail in the background, if there is any. Returns at once. */
export function startAnalysis(): void {
  if (running || store().isPaused()) return
  const installed = getInstalledModel()
  const model = installed ? findCatalogModel(installed.id) : undefined
  if (!model) return
  if (store().pendingIds(PROMPT_VERSION, 1).length === 0) return

  const controller = new AbortController()
  running = controller
  lastError = null
  timings.length = 0
  // The built worker sits next to this file's bundle.
  const engine = new ModelEngine(join(__dirname, 'analysis-worker.js'), modelPath(model))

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
    modelId: model.id,
    ask: (prompt, signal) => engine.ask(prompt, signal),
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
      // The model holds several gigabytes; give them back while there is nothing to do.
      engine.stop()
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

export function registerAnalysisIpcHandlers(): void {
  ipcMain.handle(IPC.getAnalysisStatus, (): AnalysisStatus => status())

  ipcMain.handle(IPC.getRecentAnalyses, (): AnalyzedMessage[] =>
    store().recent(PROMPT_VERSION, RECENT_LIMIT)
  )

  ipcMain.handle(IPC.pauseAnalysis, (): void => {
    store().setPaused(true)
    running?.abort()
    broadcast()
  })

  ipcMain.handle(IPC.resumeAnalysis, (): void => {
    store().setPaused(false)
    lastError = null
    startAnalysis()
    broadcast()
  })

  // Do not leave the model process behind when the app goes.
  app.on('before-quit', () => running?.abort())
}
