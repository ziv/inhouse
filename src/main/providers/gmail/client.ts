import { DOWNLOAD_RATE_PER_MINUTE } from '../../../shared/types'
import type { GmailMessage } from '../../mail/parse'

// Imports nothing from Electron, so it can be exercised with plain Node
// against a stand-in server.

const DEFAULT_BASE_URL = 'https://gmail.googleapis.com/gmail/v1'

/**
 * What each call costs against Gmail's quota, in quota units. Google allows
 * 6,000 units per user per minute. Values are from the quota reference
 * (developers.google.com/workspace/gmail/api/reference/quota), read 2026-12-02.
 */
const COST = {
  listMessages: 5,
  /** With `format=full`. The lighter formats cost 20 but carry no body. */
  getMessage: 60,
  getAttachment: 20
} as const

/** Spend a little under the limit so listing and retries have room. */
const DEFAULT_UNITS_PER_MINUTE = DOWNLOAD_RATE_PER_MINUTE * COST.getMessage

/** Units that may be spent at once after an idle stretch; a handful of messages. */
const BURST_UNITS = 5 * COST.getMessage

/** Retries for failures that are not about rate: dropped connections and server errors. */
const MAX_TRANSIENT_ATTEMPTS = 6
/**
 * The quota is counted per minute, so a rate limit clears by itself. Keep
 * waiting for about ten minutes before treating it as a real failure.
 */
const MAX_RATE_LIMIT_WAITS = 12
const MAX_BACKOFF_MS = 60_000

export class GmailApiError extends Error {
  readonly status: number
  /** Google's machine-readable reason, such as "rateLimitExceeded". */
  readonly reason: string | null

  constructor(status: number, reason: string | null, message: string) {
    super(message)
    this.name = 'GmailApiError'
    this.status = status
    this.reason = reason
  }
}

export interface MessagePage {
  messages: { id: string; threadId: string }[]
  nextPageToken: string | null
}

export interface GmailClient {
  listMessages(query: { afterEpoch: number | null; pageToken: string | null }): Promise<MessagePage>
  getMessage(id: string): Promise<GmailMessage>
  /** Content of a body part Gmail did not inline, as base64url. */
  getAttachmentData(messageId: string, attachmentId: string): Promise<string>
}

export interface GmailClientOptions {
  /** Returns a valid access token. `forceRefresh` is set after the API rejected the last one. */
  getAccessToken: (forceRefresh: boolean) => Promise<string>
  signal: AbortSignal
  baseUrl?: string
  /** Quota units to spend per minute. Infinity turns pacing off. */
  unitsPerMinute?: number
  /** Replaceable so tests do not have to wait out real backoff delays. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

export function createGmailClient(options: GmailClientOptions): GmailClient {
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
  const sleep = options.sleep ?? abortableSleep
  const { signal } = options
  const budget = createBudget(options.unitsPerMinute ?? DEFAULT_UNITS_PER_MINUTE, sleep)

  // When Google asks one request to slow down, every request waits, since the
  // limit is on the account and not on the individual call.
  let pausedUntil = 0

  async function request<T>(path: string, cost: number): Promise<T> {
    let refreshed = false
    let transientFailures = 0
    let rateLimitWaits = 0

    for (;;) {
      await budget.spend(cost, signal)
      const wait = pausedUntil - Date.now()
      if (wait > 0) await sleep(wait, signal)
      signal.throwIfAborted()

      let response: Response
      try {
        const token = await options.getAccessToken(false)
        response = await fetch(`${baseUrl}${path}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal
        })
      } catch (err) {
        // A failure to get a token is final; a failure to connect is worth retrying.
        const retryable = !signal.aborted && err instanceof TypeError
        if (!retryable || ++transientFailures >= MAX_TRANSIENT_ATTEMPTS) throw err
        await sleep(backoff(transientFailures, 1000), signal)
        continue
      }

      if (response.ok) return (await response.json()) as T

      const { reason, message } = await readError(response)

      if (response.status === 401 && !refreshed) {
        refreshed = true
        await options.getAccessToken(true)
        continue
      }

      const rateLimited =
        response.status === 429 || (response.status === 403 && isRateLimitReason(reason))
      if (rateLimited && ++rateLimitWaits <= MAX_RATE_LIMIT_WAITS) {
        // Google does not say how long to wait, so start at a few seconds and
        // work up to a full minute, which is the length of the quota window.
        const retryAfter = Number(response.headers.get('retry-after'))
        const delay = retryAfter > 0 ? retryAfter * 1000 : backoff(rateLimitWaits, 5000)
        pausedUntil = Math.max(pausedUntil, Date.now() + delay)
        budget.empty()
        continue
      }
      if (response.status >= 500 && ++transientFailures < MAX_TRANSIENT_ATTEMPTS) {
        pausedUntil = Math.max(pausedUntil, Date.now() + backoff(transientFailures, 1000))
        continue
      }

      throw new GmailApiError(response.status, reason, message)
    }
  }

  return {
    async listMessages({ afterEpoch, pageToken }) {
      const params = new URLSearchParams({ maxResults: '500' })
      if (afterEpoch !== null) params.set('q', `after:${afterEpoch}`)
      if (pageToken) params.set('pageToken', pageToken)
      const page = await request<{
        messages?: { id: string; threadId: string }[]
        nextPageToken?: string
      }>(`/users/me/messages?${params}`, COST.listMessages)
      return { messages: page.messages ?? [], nextPageToken: page.nextPageToken ?? null }
    },

    getMessage(id) {
      return request<GmailMessage>(
        `/users/me/messages/${encodeURIComponent(id)}?format=full`,
        COST.getMessage
      )
    },

    async getAttachmentData(messageId, attachmentId) {
      const body = await request<{ data?: string }>(
        `/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
        COST.getAttachment
      )
      return body.data ?? ''
    }
  }
}

/**
 * A token bucket over quota units: it refills steadily and each request waits
 * its turn until enough has accumulated. Requests are served in order.
 */
function createBudget(
  unitsPerMinute: number,
  sleep: (ms: number, signal: AbortSignal) => Promise<void>
): { spend: (units: number, signal: AbortSignal) => Promise<void>; empty: () => void } {
  if (!Number.isFinite(unitsPerMinute)) {
    return { spend: async () => {}, empty: () => {} }
  }
  const unitsPerMs = unitsPerMinute / 60_000
  const capacity = Math.max(BURST_UNITS, COST.getMessage)
  let available = capacity
  let updatedAt = Date.now()
  let queue: Promise<void> = Promise.resolve()

  const refill = (): void => {
    const now = Date.now()
    available = Math.min(capacity, available + (now - updatedAt) * unitsPerMs)
    updatedAt = now
  }

  return {
    spend(units, signal) {
      const turn = queue.then(async () => {
        for (;;) {
          refill()
          if (available >= units) {
            available -= units
            return
          }
          await sleep(Math.ceil((units - available) / unitsPerMs), signal)
        }
      })
      // One caller being cancelled must not block the ones queued behind it.
      queue = turn.catch(() => {})
      return turn
    },
    /** Called when Google says the quota is used up, whatever our own count says. */
    empty() {
      refill()
      available = 0
    }
  }
}

function isRateLimitReason(reason: string | null): boolean {
  return (
    reason === 'rateLimitExceeded' ||
    reason === 'userRateLimitExceeded' ||
    reason === 'RATE_LIMIT_EXCEEDED' ||
    reason === 'RESOURCE_EXHAUSTED'
  )
}

async function readError(response: Response): Promise<{ reason: string | null; message: string }> {
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: unknown; status?: unknown; errors?: { reason?: unknown }[] }
  } | null
  const first = body?.error?.errors?.[0]?.reason
  const reason =
    typeof first === 'string'
      ? first
      : typeof body?.error?.status === 'string'
        ? body.error.status
        : null
  const message =
    typeof body?.error?.message === 'string' ? body.error.message : `HTTP ${response.status}`
  return { reason, message }
}

/** Exponential backoff with jitter, starting near `firstMs` and capped at a minute. */
function backoff(attempt: number, firstMs: number): number {
  const base = Math.min(firstMs * 2 ** (attempt - 1), MAX_BACKOFF_MS)
  return base / 2 + Math.random() * (base / 2)
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
