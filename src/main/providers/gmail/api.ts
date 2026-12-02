import { ConnectError } from '../../errors'

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1'

/**
 * Confirms a fresh token can actually read mail by asking for a single message
 * id. Run at connect time so problems surface in the wizard and not later
 * during sync.
 */
export async function checkGmailAccess(accessToken: string, signal?: AbortSignal): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${GMAIL_API}/users/me/messages?maxResults=1`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal
    })
  } catch (err) {
    if (signal?.aborted) throw new ConnectError('cancelled', 'Sign-in was cancelled.')
    const detail = err instanceof Error ? err.message : String(err)
    throw new ConnectError('network', `Could not reach Gmail: ${detail}`)
  }

  if (response.ok) return

  // The most common cause is the Gmail API not being enabled in the Google
  // Cloud project; Google's own message says so and links to the fix.
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: unknown } }
  const detail =
    typeof body.error?.message === 'string' ? body.error.message : `HTTP ${response.status}`
  throw new ConnectError('unknown', `Gmail rejected the request: ${detail}`)
}
