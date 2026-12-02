import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { AnalysisStatus } from '../shared/analysis'
import { IPC, type DownloadProgress, type InhouseApi, type SyncStatus } from '../shared/types'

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

  getSyncStatuses: () => ipcRenderer.invoke(IPC.getSyncStatuses),
  startSync: (accountId, range) => ipcRenderer.invoke(IPC.startSync, accountId, range),
  pauseSync: (accountId) => ipcRenderer.invoke(IPC.pauseSync, accountId),
  resumeSync: (accountId) => ipcRenderer.invoke(IPC.resumeSync, accountId),
  onSyncProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, status: SyncStatus): void => listener(status)
    ipcRenderer.on(IPC.syncProgress, handler)
    return () => ipcRenderer.removeListener(IPC.syncProgress, handler)
  },

  getAnalysisStatus: () => ipcRenderer.invoke(IPC.getAnalysisStatus),
  getRecentAnalyses: () => ipcRenderer.invoke(IPC.getRecentAnalyses),
  pauseAnalysis: () => ipcRenderer.invoke(IPC.pauseAnalysis),
  resumeAnalysis: () => ipcRenderer.invoke(IPC.resumeAnalysis),
  onAnalysisProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, status: AnalysisStatus): void => listener(status)
    ipcRenderer.on(IPC.analysisProgress, handler)
    return () => ipcRenderer.removeListener(IPC.analysisProgress, handler)
  },

  quit: () => ipcRenderer.invoke(IPC.quit)
}

contextBridge.exposeInMainWorld('inhouse', api)
