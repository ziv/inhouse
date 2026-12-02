import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, safeStorage } from 'electron'
import type { Account, ProviderId } from '../../shared/types'

/**
 * Accounts live in a small JSON file in the app's data folder. Credentials are
 * encrypted with the OS keychain (Electron safeStorage) before they are written.
 */
interface StoredAccount extends Account {
  /** base64 of the safeStorage-encrypted credentials JSON */
  credentials: string
}

interface StoreFile {
  version: 1
  accounts: StoredAccount[]
}

function storePath(): string {
  return join(app.getPath('userData'), 'accounts.json')
}

function read(): StoreFile {
  const path = storePath()
  if (!existsSync(path)) return { version: 1, accounts: [] }
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as StoreFile
  return { version: 1, accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [] }
}

function write(file: StoreFile): void {
  const path = storePath()
  mkdirSync(dirname(path), { recursive: true })
  // Write-then-rename so a crash cannot leave a half-written file behind.
  const tmp = `${path}.tmp`
  writeFileSync(tmp, JSON.stringify(file, null, 2), { mode: 0o600 })
  renameSync(tmp, path)
}

function toPublic({ id, provider, email, addedAt }: StoredAccount): Account {
  return { id, provider, email, addedAt }
}

function encrypt(credentials: unknown): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available on this system, so credentials cannot be saved.')
  }
  return safeStorage.encryptString(JSON.stringify(credentials)).toString('base64')
}

export function listAccounts(): Account[] {
  return read().accounts.map(toPublic)
}

/** Adds the account, or replaces the credentials if this mailbox is already connected. */
export function saveAccount(provider: ProviderId, email: string, credentials: unknown): Account {
  const file = read()
  const encrypted = encrypt(credentials)
  const existing = file.accounts.find(
    (a) => a.provider === provider && a.email.toLowerCase() === email.toLowerCase()
  )

  let saved: StoredAccount
  if (existing) {
    existing.credentials = encrypted
    saved = existing
  } else {
    saved = {
      id: randomUUID(),
      provider,
      email,
      addedAt: new Date().toISOString(),
      credentials: encrypted
    }
    file.accounts.push(saved)
  }
  write(file)
  return toPublic(saved)
}

/** Decrypted credentials for an account, or null if it does not exist. */
export function getCredentials<T>(id: string): T | null {
  const account = read().accounts.find((a) => a.id === id)
  if (!account) return null
  return JSON.parse(safeStorage.decryptString(Buffer.from(account.credentials, 'base64'))) as T
}

/** Replaces the stored credentials of an existing account, for example after a token refresh. */
export function updateCredentials(id: string, credentials: unknown): void {
  const file = read()
  const account = file.accounts.find((a) => a.id === id)
  if (!account) return
  account.credentials = encrypt(credentials)
  write(file)
}

export function removeAccount(id: string): void {
  const file = read()
  write({ ...file, accounts: file.accounts.filter((a) => a.id !== id) })
}
