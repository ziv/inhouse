import { GmailApiError, type GmailClient } from '../providers/gmail/client'
import { decodeBody, parseGmailMessage } from './parse'
import type { MailStore } from './store'

// Imports nothing from Electron, so it can be exercised with plain Node.

/**
 * How many messages are downloaded at the same time. Gmail's quota allows
 * under two a second, so more than a few in flight gains nothing.
 */
const DEFAULT_CONCURRENCY = 3
const BATCH_SIZE = 200

export interface SyncOptions {
  accountId: string
  store: MailStore
  client: GmailClient
  signal: AbortSignal
  /** Called whenever the counts in the store have changed. */
  onProgress: () => void
  concurrency?: number
}

/**
 * Downloads the mail in the range recorded for this account.
 *
 * Two phases, both resumable because every step is written to the store as it
 * happens: first the ids of all matching messages are listed, then the content
 * of each one is fetched. Stopping at any point, including by aborting the
 * signal, loses nothing; calling this again carries on.
 */
export async function runSync(options: SyncOptions): Promise<void> {
  const { accountId, store, client, signal, onProgress } = options
  const state = store.getSync(accountId)
  if (!state || state.phase === 'done') return

  if (state.phase === 'listing') {
    // A check for new mail lists only from where the stored mail ends.
    const afterEpoch = state.listAfter ?? state.afterEpoch
    let pageToken = state.pageToken
    do {
      signal.throwIfAborted()
      let page
      try {
        page = await client.listMessages({ afterEpoch, pageToken })
      } catch (err) {
        // A saved page token can go stale between runs. Listing again from the
        // start is safe because known messages are skipped.
        if (pageToken && err instanceof GmailApiError && err.status === 400) {
          pageToken = null
          store.setPageToken(accountId, null)
          page = await client.listMessages({ afterEpoch, pageToken })
        } else {
          throw err
        }
      }
      // Stopping can also mean the mailbox was removed; nothing may be written after that.
      signal.throwIfAborted()
      store.addListed(accountId, page.messages)
      pageToken = page.nextPageToken
      store.setPageToken(accountId, pageToken)
      onProgress()
    } while (pageToken)
    store.startDownloading(accountId)
    onProgress()
  }

  for (;;) {
    signal.throwIfAborted()
    const ids = store.pendingIds(accountId, BATCH_SIZE)
    if (ids.length === 0) break
    await inParallel(ids, options.concurrency ?? DEFAULT_CONCURRENCY, signal, async (id) => {
      await downloadMessage(id, options)
      onProgress()
    })
  }

  store.finish(accountId, Date.now())
  onProgress()
}

async function downloadMessage(id: string, options: SyncOptions): Promise<void> {
  const { accountId, store, client } = options
  let message
  try {
    message = await client.getMessage(id)
  } catch (err) {
    // Deleted between being listed and being fetched (404), or an id Gmail no
    // longer accepts (400): there is nothing to download, now or on a retry.
    if (err instanceof GmailApiError && (err.status === 404 || err.status === 400)) {
      store.markFailed(accountId, id, err.status === 404 ? 'not_found' : `rejected: ${err.message}`)
      return
    }
    throw err
  }

  let result
  try {
    result = parseGmailMessage(message)
  } catch (err) {
    // One malformed message must not stop the rest of the mailbox.
    store.markFailed(accountId, id, `unreadable: ${err instanceof Error ? err.message : err}`)
    return
  }
  const { parsed, deferred } = result
  for (const body of deferred) {
    const data = await client.getAttachmentData(id, body.attachmentId)
    const text = decodeBody(data, body.charset)
    if (body.kind === 'text') {
      parsed.bodyText = parsed.bodyText === null ? text : `${parsed.bodyText}\n${text}`
    } else {
      parsed.bodyHtml = parsed.bodyHtml === null ? text : `${parsed.bodyHtml}\n${text}`
    }
  }
  options.signal.throwIfAborted()
  // Gmail returns the id that was asked for, but the row is keyed by it, so be explicit.
  parsed.id = id
  store.saveMessage(accountId, parsed, Date.now())
}

/** Runs `work` over the items, a few at a time. Stops handing out items after a failure. */
async function inParallel<T>(
  items: T[],
  concurrency: number,
  signal: AbortSignal,
  work: (item: T) => Promise<void>
): Promise<void> {
  let next = 0
  let failure: { error: unknown } | null = null

  const worker = async (): Promise<void> => {
    while (next < items.length && !failure && !signal.aborted) {
      const item = items[next++]!
      try {
        await work(item)
      } catch (error) {
        failure ??= { error }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))

  if (failure) throw (failure as { error: unknown }).error
  signal.throwIfAborted()
}
