import { app, BrowserWindow, ipcMain } from 'electron'
import { IPC, type Account, type ConnectResult } from '../shared/types'
import { getCredentials, listAccounts, removeAccount, saveAccount } from './accounts/store'
import { getGoogleOAuthConfig } from './config'
import { toConnectFailure } from './errors'
import { deleteMailFor } from './mail/ipc'
import { checkGmailAccess } from './providers/gmail/api'
import { authorizeGmail, revokeGmailToken, type GmailTokens } from './providers/gmail/oauth'

let pendingConnect: AbortController | null = null

export function registerIpcHandlers(): void {
  ipcMain.handle(IPC.listAccounts, (): Account[] => listAccounts())

  ipcMain.handle(IPC.removeAccount, async (_event, id: unknown): Promise<void> => {
    if (typeof id !== 'string') return
    let tokens: GmailTokens | null = null
    try {
      tokens = getCredentials<GmailTokens>(id)
    } catch (err) {
      console.warn('Could not read the stored credentials; removing the account anyway.', err)
    }
    deleteMailFor(id)
    removeAccount(id)
    if (tokens) await revokeGmailToken(tokens.refreshToken)
  })

  ipcMain.handle(IPC.connectGmail, async (event): Promise<ConnectResult> => {
    if (pendingConnect) {
      return { ok: false, code: 'in_progress', message: 'A sign-in is already in progress.' }
    }
    const config = getGoogleOAuthConfig()
    if (!config) {
      return {
        ok: false,
        code: 'not_configured',
        message:
          'The Google OAuth client is not configured. Copy .env.example to .env, fill in the client ID and secret, and restart the app.'
      }
    }

    const controller = new AbortController()
    pendingConnect = controller
    try {
      const { email, tokens } = await authorizeGmail(config, controller.signal)
      // Fails here, with Google's explanation, if the Gmail API is not enabled.
      await checkGmailAccess(tokens.accessToken, controller.signal)
      const account = saveAccount('gmail', email, tokens)
      return { ok: true, account }
    } catch (err) {
      return toConnectFailure(err)
    } finally {
      pendingConnect = null
      // The person is in their browser at this point; bring them back.
      const window = BrowserWindow.fromWebContents(event.sender)
      if (window && !window.isDestroyed() && !controller.signal.aborted) {
        if (window.isMinimized()) window.restore()
        window.show()
        window.focus()
      }
    }
  })

  ipcMain.handle(IPC.cancelConnect, (): void => {
    pendingConnect?.abort()
  })

  ipcMain.handle(IPC.quit, (): void => {
    app.quit()
  })
}
