import { app, BrowserWindow, ipcMain } from 'electron'
import {
  IPC,
  type Account,
  type ConnectResult,
  type GoogleClientInfo,
  type GoogleClientResult
} from '../shared/types'
import { getCredentials, listAccounts, removeAccount, saveAccount } from './accounts/store'
import {
  getGoogleClientInfo,
  getGoogleOAuthConfig,
  removeOwnGoogleClient,
  saveOwnGoogleClient
} from './config'
import { toConnectFailure } from './errors'
import { deleteMailFor } from './mail/ipc'
import { checkGmailAccess } from './providers/gmail/api'
import { authorizeGmail, revokeGmailToken, type GmailTokens } from './providers/gmail/oauth'

let pendingConnect: AbortController | null = null

/**
 * A mailbox's sign-in only works with the client it was made through, so the
 * client can be changed only while no mailbox is connected.
 */
function changeGoogleClient(change: () => void): GoogleClientResult {
  if (pendingConnect) {
    return { ok: false, message: 'Finish or cancel the sign-in first.' }
  }
  if (listAccounts().length > 0) {
    return { ok: false, message: 'Disconnect the mailbox before changing the Google client.' }
  }
  try {
    change()
    return { ok: true, info: getGoogleClientInfo() }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Something went wrong.' }
  }
}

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
          'This copy of Inhouse has no Google client to sign in with. Enter the client ID and secret of your own Google Cloud OAuth client to continue.'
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

  ipcMain.handle(IPC.getGoogleClient, (): GoogleClientInfo => getGoogleClientInfo())

  ipcMain.handle(
    IPC.saveGoogleClient,
    (_event, clientId: unknown, clientSecret: unknown): GoogleClientResult =>
      changeGoogleClient(() => {
        if (typeof clientId !== 'string' || typeof clientSecret !== 'string') {
          throw new Error('Enter both the client ID and the client secret.')
        }
        saveOwnGoogleClient(clientId, clientSecret)
      })
  )

  ipcMain.handle(
    IPC.removeGoogleClient,
    (): GoogleClientResult => changeGoogleClient(removeOwnGoogleClient)
  )

  ipcMain.handle(IPC.quit, (): void => {
    app.quit()
  })
}
