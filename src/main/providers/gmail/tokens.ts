import { getCredentials, updateCredentials } from '../../accounts/store'
import { getGoogleOAuthConfig } from '../../config'
import { refreshGmailTokens, SignInRequiredError, type GmailTokens } from './oauth'

/** Refresh a little early so a token does not expire in the middle of a request. */
const EXPIRY_MARGIN_MS = 60_000

const refreshing = new Map<string, Promise<string>>()

/**
 * Returns a function that yields a valid access token for the account,
 * refreshing and saving it when needed. Parallel callers share one refresh.
 */
export function accessTokenProvider(
  accountId: string,
  signal?: AbortSignal
): (forceRefresh: boolean) => Promise<string> {
  return async (forceRefresh) => {
    const pending = refreshing.get(accountId)
    if (pending) return pending

    const tokens = readTokens(accountId)
    if (!forceRefresh && tokens.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
      return tokens.accessToken
    }

    const refresh = (async () => {
      const config = getGoogleOAuthConfig()
      if (!config) throw new Error('The Google OAuth client is not configured.')
      const fresh = await refreshGmailTokens(config, tokens, signal)
      updateCredentials(accountId, fresh)
      return fresh.accessToken
    })()
    refreshing.set(accountId, refresh)
    try {
      return await refresh
    } finally {
      refreshing.delete(accountId)
    }
  }
}

function readTokens(accountId: string): GmailTokens {
  let tokens: GmailTokens | null
  try {
    tokens = getCredentials<GmailTokens>(accountId)
  } catch {
    // Stored credentials that cannot be decrypted are as good as missing.
    tokens = null
  }
  if (!tokens?.refreshToken) throw new SignInRequiredError()
  return tokens
}
