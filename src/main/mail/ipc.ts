import { BrowserWindow, ipcMain, powerSaveBlocker } from 'electron'
import { IPC, SYNC_RANGES, type SyncRange, type SyncStatus } from '../../shared/types'
import { listAccounts } from '../accounts/store'
import { broadcastAnalysis, mailArrived, stopForMailRemoval } from '../analysis/ipc'
import { appDatabase } from '../db/app'
import { createGmailClient } from '../providers/gmail/client'
import { SignInRequiredError } from '../providers/gmail/oauth'
import { accessTokenProvider } from '../providers/gmail/tokens'
import { rangeStart, widened } from '../../shared/range'
import { MailStore, type SyncRecord } from './store'
import { runSync } from './sync'

/** At most this often, the renderer is told about progress. */
const PROGRESS_INTERVAL_MS = 250

/**
 * A check for new mail starts this long before the newest stored message, in
 * seconds. Gmail's search is by day in places and mail can be filed a little
 * late; listing a day twice costs next to nothing, since known mail is skipped.
 */
const NEW_MAIL_OVERLAP_S = 24 * 60 * 60

let mailStore: MailStore | null = null

function store(): MailStore {
  mailStore ??= new MailStore(appDatabase())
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
    ...store().counts(record.accountId),
    since: record.afterEpoch === null ? null : record.afterEpoch * 1000,
    checkedAt: record.finishedAt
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
    mailArrived()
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
      mailArrived(true)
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

/**
 * Looks for mail that arrived after the newest stored message of a mailbox.
 * A download that has not finished finds new mail by itself; when the mailbox
 * was asked for by name it is carried on, otherwise it is left as it is, so a
 * download someone paused stays paused.
 */
function checkNewMail(accountId: string, named: boolean): void {
  const record = store().getSync(accountId)
  if (!record || running.has(accountId)) return
  if (record.phase !== 'done') {
    if (named && !record.needsSignIn) {
      store().setPaused(accountId, false)
      launch(accountId)
    }
    return
  }
  const newest = store().newestDate(accountId)
  let listAfter = newest === null ? null : Math.floor(newest / 1000) - NEW_MAIL_OVERLAP_S
  // Never further back than the range itself.
  if (listAfter !== null && record.afterEpoch !== null) {
    listAfter = Math.max(listAfter, record.afterEpoch)
  }
  store().beginNewMailCheck(accountId, listAfter, Date.now())
  launch(accountId)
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
    const target = widened(
      store().getSync(account.id),
      range as SyncRange,
      rangeStart(range as SyncRange, now)
    )
    store().beginSync(account.id, target.range, target.afterEpoch, now.getTime())
    launch(account.id)
    return toStatus(store().getSync(account.id)!)
  })

  ipcMain.handle(IPC.checkNewMail, (_event, accountId: unknown): void => {
    const ids =
      typeof accountId === 'string' ? [accountId] : listAccounts().map((account) => account.id)
    for (const id of ids) checkNewMail(id, typeof accountId === 'string')
  })

  ipcMain.handle(IPC.clearMail, (): void => {
    // Nothing may be written about the mail once it is gone.
    for (const controller of running.values()) controller.abort()
    running.clear()
    stopForMailRemoval()
    store().clearAll()
    broadcastAnalysis()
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
