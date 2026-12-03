import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, safeStorage } from 'electron'
import type { GoogleClientInfo } from '../shared/types'

export interface GoogleOAuthConfig {
  clientId: string
  clientSecret: string
}

// Sign-in goes through a Google Cloud OAuth client. A build can carry one (from
// .env, compiled in), and the person using the app can enter their own instead.
// Their own wins when both exist.

/** What Google gives a client of type "Desktop app" as its ID. */
const CLIENT_ID_FORM = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i
const MAX_SECRET_LENGTH = 200

interface StoredClient {
  version: 1
  clientId: string
  /** base64 of the safeStorage-encrypted client secret */
  secret: string
}

function builtInClient(): GoogleOAuthConfig | null {
  const clientId = import.meta.env.MAIN_VITE_GOOGLE_CLIENT_ID?.trim()
  const clientSecret = import.meta.env.MAIN_VITE_GOOGLE_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) return null
  return { clientId, clientSecret }
}

function storePath(): string {
  return join(app.getPath('userData'), 'google-client.json')
}

function readStored(): StoredClient | null {
  const path = storePath()
  if (!existsSync(path)) return null
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<StoredClient>
    if (typeof parsed.clientId !== 'string' || typeof parsed.secret !== 'string') return null
    return { version: 1, clientId: parsed.clientId, secret: parsed.secret }
  } catch {
    return null
  }
}

function ownClient(): GoogleOAuthConfig | null {
  const stored = readStored()
  if (!stored) return null
  try {
    const clientSecret = safeStorage.decryptString(Buffer.from(stored.secret, 'base64'))
    return { clientId: stored.clientId, clientSecret }
  } catch (err) {
    // A secret that cannot be read is as good as missing; it has to be entered again.
    console.warn('Could not read the stored Google client secret:', err)
    return null
  }
}

/** The client sign-in should use, or null when there is none. */
export function getGoogleOAuthConfig(): GoogleOAuthConfig | null {
  return ownClient() ?? builtInClient()
}

/** Which client is in use. Never includes a secret. */
export function getGoogleClientInfo(): GoogleClientInfo {
  const hasBuiltIn = builtInClient() !== null
  const own = ownClient()
  if (own) return { source: 'own', clientId: own.clientId, hasBuiltIn }
  return { source: hasBuiltIn ? 'built-in' : 'none', clientId: null, hasBuiltIn }
}

/** Saves the person's own client. Throws an Error with a message for them when the values cannot be right. */
export function saveOwnGoogleClient(clientId: string, clientSecret: string): void {
  const id = clientId.trim()
  const secret = clientSecret.trim()
  if (!CLIENT_ID_FORM.test(id)) {
    throw new Error('A client ID looks like 1234567890-abc123.apps.googleusercontent.com.')
  }
  if (!secret || secret.length > MAX_SECRET_LENGTH || /\s/.test(secret)) {
    throw new Error('Enter the client secret exactly as Google shows it.')
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available on this system, so the client cannot be saved.')
  }

  const stored: StoredClient = {
    version: 1,
    clientId: id,
    secret: safeStorage.encryptString(secret).toString('base64')
  }
  const path = storePath()
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(stored, null, 2), { mode: 0o600 })
  renameSync(tmp, path)
}

/** Goes back to the client the build came with, if it has one. */
export function removeOwnGoogleClient(): void {
  rmSync(storePath(), { force: true })
}
