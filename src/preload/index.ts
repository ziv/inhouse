import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type DownloadProgress, type InhouseApi } from '../shared/types'

const api: InhouseApi = {
  listAccounts: () => ipcRenderer.invoke(IPC.listAccounts),
  removeAccount: (id) => ipcRenderer.invoke(IPC.removeAccount, id),
  connectGmail: () => ipcRenderer.invoke(IPC.connectGmail),
  cancelConnect: () => ipcRenderer.invoke(IPC.cancelConnect),

  getInstalledModel: () => ipcRenderer.invoke(IPC.getInstalledModel),
  getModelRecommendations: () => ipcRenderer.invoke(IPC.getModelRecommendations),
  downloadModel: (id) => ipcRenderer.invoke(IPC.downloadModel, id),
  cancelModelDownload: () => ipcRenderer.invoke(IPC.cancelModelDownload),
  onModelDownloadProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, progress: DownloadProgress): void =>
      listener(progress)
    ipcRenderer.on(IPC.modelDownloadProgress, handler)
    return () => ipcRenderer.removeListener(IPC.modelDownloadProgress, handler)
  },

  quit: () => ipcRenderer.invoke(IPC.quit)
}

contextBridge.exposeInMainWorld('inhouse', api)
