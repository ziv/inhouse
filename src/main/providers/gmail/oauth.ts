import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { shell } from 'electron'
import type { GoogleOAuthConfig } from '../../config'
import { ConnectError } from '../../errors'

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke'

/**
 * The narrowest scope that can read mail: messages, threads, attachments and
 * history. It does not cover labels, settings or the profile endpoint.
 */
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.messages.readonly'

/**
 * `openid email` only reveals which Google account signed in. It is needed
 * because GMAIL_SCOPE cannot call the Gmail profile endpoint.
 */
const REQUESTED_SCOPES = ['openid', 'email', GMAIL_SCOPE]

const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000

export interface GmailTokens {
  accessToken: string
  refreshToken: string
  /** Epoch milliseconds */
  expiresAt: number
  scope: string
}

export interface GmailAuthorization {
  /** Address of the Google account that signed in. */
  email: string
  tokens: GmailTokens
}

/**
 * OAuth 2.0 authorization-code flow for installed apps: PKCE plus a loopback
 * redirect. Sign-in happens in the system browser because Google rejects
 * embedded webviews.
 */
export async function authorizeGmail(
  config: GoogleOAuthConfig,
  cancelSignal: AbortSignal
): Promise<GmailAuthorization> {
  const signal = AbortSignal.any([cancelSignal, AbortSignal.timeout(SIGN_IN_TIMEOUT_MS)])
  const abortError = (): ConnectError =>
    cancelSignal.aborted
      ? new ConnectError('cancelled', 'Sign-in was cancelled.')
      : new ConnectError('timeout', 'Sign-in timed out. Please try again.')

  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  const state = base64url(randomBytes(16))

  const server = createServer()
  try {
    const port = await listenOnLoopback(server)
    const redirectUri = `http://127.0.0.1:${port}`

    const code = waitForCode(server, state, signal, abortError)
    // Settles later than this function can if opening the browser fails.
    code.catch(() => {})

    const authUrl = new URL(AUTH_ENDPOINT)
    authUrl.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: REQUESTED_SCOPES.join(' '),
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      access_type: 'offline',
      // Forces Google to return a refresh token even on a repeat sign-in.
      prompt: 'consent'
    }).toString()
    await shell.openExternal(authUrl.toString())

    return await exchangeCode(config, await code, verifier, redirectUri, signal, abortError)
  } finally {
    server.close()
    server.closeAllConnections()
  }
}

/** Thrown when Google no longer accepts the stored sign-in and the person has to connect again. */
export class SignInRequiredError extends Error {
  constructor() {
    super('The Google sign-in has expired. Disconnect the mailbox and connect it again.')
    this.name = 'SignInRequiredError'
  }
}

/** Trades the long-lived refresh token for a fresh one-hour access token. */
export async function refreshGmailTokens(
  config: GoogleOAuthConfig,
  tokens: GmailTokens,
  signal?: AbortSignal
): Promise<GmailTokens> {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
      client_id: config.clientId,
      client_secret: config.clientSecret
    }),
    signal
  })
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>

  // Revoked by the person, or expired (after 7 days while the app is in testing).
  if (response.status === 400 && body.error === 'invalid_grant') {
    throw new SignInRequiredError()
  }
  const { access_token, expires_in, refresh_token } = body
  if (!response.ok || typeof access_token !== 'string' || typeof expires_in !== 'number') {
    const detail = body.error_description ?? body.error ?? `HTTP ${response.status}`
    throw new Error(`Google could not refresh the sign-in: ${String(detail)}`)
  }
  return {
    ...tokens,
    accessToken: access_token,
    expiresAt: Date.now() + expires_in * 1000,
    // Google only sends a new refresh token when it rotates the old one.
    refreshToken: typeof refresh_token === 'string' ? refresh_token : tokens.refreshToken
  }
}

/** Best effort: tells Google to invalidate the grant when an account is removed. */
export async function revokeGmailToken(refreshToken: string): Promise<void> {
  try {
    await fetch(REVOKE_ENDPOINT, {
      method: 'POST',
      body: new URLSearchParams({ token: refreshToken }),
      signal: AbortSignal.timeout(10_000)
    })
  } catch (err) {
    console.warn('Could not revoke the Google token:', err)
  }
}

function listenOnLoopback(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve((server.address() as AddressInfo).port)
    })
  })
}

function waitForCode(
  server: Server,
  expectedState: string,
  signal: AbortSignal,
  abortError: () => ConnectError
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError())
      return
    }
    signal.addEventListener('abort', () => reject(abortError()), { once: true })

    server.on('request', (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (req.method !== 'GET' || url.pathname !== '/') {
        res.writeHead(404).end()
        return
      }
      // Anything without our state did not come from the sign-in we started.
      if (url.searchParams.get('state') !== expectedState) {
        res.writeHead(400).end()
        return
      }

      const code = url.searchParams.get('code')
      if (code) {
        sendPage(res, 'Signed in', 'You can close this tab and go back to Inhouse.')
        resolve(code)
        return
      }

      const error = url.searchParams.get('error') ?? 'unknown_error'
      sendPage(res, 'Sign-in was not completed', 'Go back to Inhouse to try again.')
      reject(
        error === 'access_denied'
          ? new ConnectError('access_denied', 'Access was not granted in the Google sign-in page.')
          : new ConnectError('unknown', `Google returned an error: ${error}`)
      )
    })
  })
}

async function exchangeCode(
  config: GoogleOAuthConfig,
  code: string,
  verifier: string,
  redirectUri: string,
  signal: AbortSignal,
  abortError: () => ConnectError
): Promise<GmailAuthorization> {
  let response: Response
  try {
    response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri
      }),
      signal
    })
  } catch (err) {
    if (signal.aborted) throw abortError()
    throw new ConnectError('network', `Could not reach Google: ${errorText(err)}`)
  }

  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    const detail = body.error_description ?? body.error ?? `HTTP ${response.status}`
    throw new ConnectError('unknown', `Google rejected the sign-in: ${String(detail)}`)
  }

  const { access_token, refresh_token, expires_in, scope, id_token } = body
  if (typeof access_token !== 'string' || typeof expires_in !== 'number') {
    throw new ConnectError('unknown', 'Google returned an unexpected token response.')
  }
  // Google lets people untick individual permissions on the consent page.
  const granted = typeof scope === 'string' ? scope.split(' ') : []
  if (!granted.includes(GMAIL_SCOPE)) {
    throw new ConnectError(
      'missing_scope',
      'Permission to read mail was not granted. Try again and leave the Gmail permission ticked.'
    )
  }
  if (typeof refresh_token !== 'string') {
    throw new ConnectError('unknown', 'Google did not return a refresh token.')
  }

  return {
    email: emailFromIdToken(id_token),
    tokens: {
      accessToken: access_token,
      refreshToken: refresh_token,
      expiresAt: Date.now() + expires_in * 1000,
      scope: granted.join(' ')
    }
  }
}

/**
 * Reads the address out of the ID token. The token arrived straight from
 * Google's token endpoint over TLS, so its signature does not need checking.
 */
function emailFromIdToken(idToken: unknown): string {
  try {
    const payload = typeof idToken === 'string' ? idToken.split('.')[1] : undefined
    if (payload) {
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        email?: unknown
      }
      if (typeof claims.email === 'string' && claims.email) return claims.email
    }
  } catch {
    // Falls through to the error below.
  }
  throw new ConnectError('unknown', 'Google did not say which account signed in.')
}

function sendPage(res: ServerResponse, title: string, text: string): void {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' })
  res.end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Inhouse</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
    font: 16px/1.5 system-ui, sans-serif; }
  main { text-align: center; padding: 24px; }
  h1 { font-size: 22px; margin: 0 0 8px; }
  p { margin: 0; opacity: 0.7; }
</style>
</head>
<body><main><h1>${title}</h1><p>${text}</p></main></body>
</html>`)
}

function base64url(bytes: Buffer): string {
  return bytes.toString('base64url')
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
