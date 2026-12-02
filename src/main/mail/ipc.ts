import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, powerSaveBlocker } from 'electron'
import { IPC, SYNC_RANGES, type SyncRange, type SyncStatus } from '../../shared/types'
import { listAccounts } from '../accounts/store'
import { openDatabase } from '../db/database'
import { createGmailClient } from '../providers/gmail/client'
import { SignInRequiredError } from '../providers/gmail/oauth'
import { accessTokenProvider } from '../providers/gmail/tokens'
import { rangeStart } from './range'
import { MailStore, type SyncRecord } from './store'
import { runSync } from './sync'

/** At most this often, the renderer is told about progress. */
const PROGRESS_INTERVAL_MS = 250

let mailStore: MailStore | null = null

function store(): MailStore {
  mailStore ??= new MailStore(openDatabase(join(app.getPath('userData'), 'mail.sqlite')))
  return mailStore
}

/** Downloads in flight, by account id. */
const running = new Map<string, AbortController>()

function toStatus(record: SyncRecord): SyncStatus {
  return {
    accountId: record.accountId,
    range: record.range,
    phase: record.phase,
    running: running.has(record.accountId),
    paused: record.paused,
    error: record.error,
    needsSignIn: record.needsSignIn,
    ...store().counts(record.accountId)
  }
}

function broadcast(accountId: string): void {
  const record = store().getSync(accountId)
  if (!record) return
  const status = toStatus(record)
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(IPC.syncProgress, status)
  }
}

/** Starts (or continues) downloading in the background. Returns immediately. */
function launch(accountId: string): void {
  if (running.has(accountId)) return
  const record = store().getSync(accountId)
  if (!record || record.phase === 'done') return

  const controller = new AbortController()
  running.set(accountId, controller)
  store().setError(accountId, null)

  let lastBroadcast = 0
  const onProgress = (): void => {
    const now = Date.now()
    if (now - lastBroadcast < PROGRESS_INTERVAL_MS) return
    lastBroadcast = now
    broadcast(accountId)
  }

  // A long download should not be cut short by the computer going to sleep.
  const blocker = powerSaveBlocker.start('prevent-app-suspension')
  const client = createGmailClient({
    getAccessToken: accessTokenProvider(accountId, controller.signal),
    signal: controller.signal
  })

  void runSync({ accountId, store: store(), client, signal: controller.signal, onProgress })
    .catch((err: unknown) => {
      // Aborting is how pausing and disconnecting stop the download; not a failure.
      if (controller.signal.aborted) return
      console.error(`Mail download for ${accountId} stopped:`, err)
      // The account may have been removed while a request was in flight.
      if (!store().getSync(accountId)) return
      store().setError(
        accountId,
        err instanceof Error ? err.message : 'Something went wrong.',
        err instanceof SignInRequiredError
      )
    })
    .finally(() => {
      powerSaveBlocker.stop(blocker)
      // A restart may already have registered a newer run under this account.
      if (running.get(accountId) === controller) running.delete(accountId)
      broadcast(accountId)
    })

  broadcast(accountId)
}

function stop(accountId: string): void {
  running.get(accountId)?.abort()
}

/** Stops any download for the account and deletes all of its stored mail. */
export function deleteMailFor(accountId: string): void {
  stop(accountId)
  store().deleteAccount(accountId)
}

/** Continues downloads that were cut off by the app closing. Paused ones stay paused. */
export function resumeInterruptedSyncs(): void {
  const accountIds = new Set(listAccounts().map((account) => account.id))
  for (const record of store().listSyncs()) {
    if (!accountIds.has(record.accountId)) {
      store().deleteAccount(record.accountId)
    } else if (record.phase !== 'done' && !record.paused && !record.needsSignIn) {
      launch(record.accountId)
    }
  }
}

export function registerMailIpcHandlers(): void {
  ipcMain.handle(IPC.getSyncStatuses, (): SyncStatus[] => store().listSyncs().map(toStatus))

  ipcMain.handle(IPC.startSync, (_event, accountId: unknown, range: unknown): SyncStatus => {
    const account = listAccounts().find((candidate) => candidate.id === accountId)
    if (!account) throw new Error('That mailbox is not connected.')
    if (!SYNC_RANGES.includes(range as SyncRange)) throw new Error('Unknown range.')

    stop(account.id)
    running.delete(account.id)
    const now = new Date()
    store().beginSync(account.id, range as SyncRange, rangeStart(range as SyncRange, now), now.getTime())
    launch(account.id)
    return toStatus(store().getSync(account.id)!)
  })

  ipcMain.handle(IPC.pauseSync, (_event, accountId: unknown): void => {
    if (typeof accountId !== 'string' || !store().getSync(accountId)) return
    store().setPaused(accountId, true)
    stop(accountId)
    broadcast(accountId)
  })

  ipcMain.handle(IPC.resumeSync, (_event, accountId: unknown): void => {
    if (typeof accountId !== 'string' || !store().getSync(accountId)) return
    store().setPaused(accountId, false)
    launch(accountId)
    broadcast(accountId)
  })
}
