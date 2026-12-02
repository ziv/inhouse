export interface GoogleOAuthConfig {
  clientId: string
  clientSecret: string
}

/** Returns null when .env has not been filled in yet. */
export function getGoogleOAuthConfig(): GoogleOAuthConfig | null {
  const clientId = import.meta.env.MAIN_VITE_GOOGLE_CLIENT_ID?.trim()
  const clientSecret = import.meta.env.MAIN_VITE_GOOGLE_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}
