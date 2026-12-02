export type ProviderId = 'gmail'

/** A connected mailbox as the renderer sees it. Credentials never leave the main process. */
export interface Account {
  id: string
  provider: ProviderId
  email: string
  /** ISO 8601 timestamp */
  addedAt: string
}

export type ConnectErrorCode =
  | 'not_configured'
  | 'in_progress'
  | 'cancelled'
  | 'timeout'
  | 'access_denied'
  | 'missing_scope'
  | 'network'
  | 'unknown'

export type ConnectResult =
  | { ok: true; account: Account }
  | { ok: false; code: ConnectErrorCode; message: string }

/** The API the preload script exposes to the renderer as `window.inhouse`. */
export interface InhouseApi {
  listAccounts(): Promise<Account[]>
  removeAccount(id: string): Promise<void>
  /** Opens Google's sign-in page in the system browser and resolves when the flow ends. */
  connectGmail(): Promise<ConnectResult>
  /** Aborts a sign-in started with `connectGmail`. */
  cancelConnect(): Promise<void>
}

export const IPC = {
  listAccounts: 'accounts:list',
  removeAccount: 'accounts:remove',
  connectGmail: 'gmail:connect',
  cancelConnect: 'gmail:cancel-connect'
} as const
