import type { GmailMessage } from '../../mail/parse'

// Imports nothing from Electron, so it can be exercised with plain Node
// against a stand-in server.

const DEFAULT_BASE_URL = 'https://gmail.googleapis.com/gmail/v1'
const MAX_ATTEMPTS = 7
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
  /** Replaceable so tests do not have to wait out real backoff delays. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}

export function createGmailClient(options: GmailClientOptions): GmailClient {
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
  const sleep = options.sleep ?? abortableSleep
  const { signal } = options

  // When Google asks one request to slow down, every request waits, since the
  // limit is on the account and not on the individual call.
  let pausedUntil = 0

  async function request<T>(path: string): Promise<T> {
    let refreshed = false
    for (let attempt = 1; ; attempt++) {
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
        if (signal.aborted || !(err instanceof TypeError) || attempt >= MAX_ATTEMPTS) throw err
        await sleep(backoff(attempt), signal)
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
      if ((rateLimited || response.status >= 500) && attempt < MAX_ATTEMPTS) {
        const retryAfter = Number(response.headers.get('retry-after'))
        const delay = retryAfter > 0 ? retryAfter * 1000 : backoff(attempt)
        pausedUntil = Math.max(pausedUntil, Date.now() + delay)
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
      }>(`/users/me/messages?${params}`)
      return { messages: page.messages ?? [], nextPageToken: page.nextPageToken ?? null }
    },

    getMessage(id) {
      return request<GmailMessage>(`/users/me/messages/${encodeURIComponent(id)}?format=full`)
    },

    async getAttachmentData(messageId, attachmentId) {
      const body = await request<{ data?: string }>(
        `/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
      )
      return body.data ?? ''
    }
  }
}

function isRateLimitReason(reason: string | null): boolean {
  return (
    reason === 'rateLimitExceeded' ||
    reason === 'userRateLimitExceeded' ||
    reason === 'RATE_LIMIT_EXCEEDED'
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

/** Exponential backoff with jitter: about 1s, 2s, 4s… capped at a minute. */
function backoff(attempt: number): number {
  const base = Math.min(1000 * 2 ** (attempt - 1), MAX_BACKOFF_MS)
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
