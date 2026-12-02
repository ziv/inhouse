import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type InhouseApi } from '../shared/types'

const api: InhouseApi = {
  listAccounts: () => ipcRenderer.invoke(IPC.listAccounts),
  removeAccount: (id) => ipcRenderer.invoke(IPC.removeAccount, id),
  connectGmail: () => ipcRenderer.invoke(IPC.connectGmail),
  cancelConnect: () => ipcRenderer.invoke(IPC.cancelConnect)
}

contextBridge.exposeInMainWorld('inhouse', api)
