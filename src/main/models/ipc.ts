import { ipcMain, powerSaveBlocker } from 'electron'
import {
  IPC,
  type DownloadProgress,
  type DownloadResult,
  type InstalledModel,
  type ModelRecommendations
} from '../../shared/types'
import { startAnalysis } from '../analysis/ipc'
import { CATALOG, downloadUrl, findCatalogModel, sourceUrl } from './catalog'
import { DownloadError, downloadFile } from './download'
import { detectHardware } from './hardware'
import { recommendModels } from './recommend'
import { getInstalledModel, modelPath, modelsDir, partialBytes, setActiveModel } from './store'

/** Free space to leave on the disk beyond the model itself. */
const DISK_MARGIN_BYTES = 500 * 1024 * 1024

let pendingDownload: AbortController | null = null

export function registerModelIpcHandlers(): void {
  ipcMain.handle(IPC.getInstalledModel, (): InstalledModel | null => getInstalledModel())

  ipcMain.handle(IPC.getModelRecommendations, async (): Promise<ModelRecommendations> => {
    const hardware = await detectHardware(modelsDir())
    const { models, note } = recommendModels(hardware, CATALOG)
    return {
      hardware,
      note,
      options: models.map(({ model, fit }, index) => {
        const partial = partialBytes(model)
        return {
          id: model.id,
          name: model.name,
          maker: model.maker,
          parameters: model.parameters,
          sizeBytes: model.sizeBytes,
          license: model.license,
          licenseUrl: model.licenseUrl,
          sourceUrl: sourceUrl(model),
          summary: model.summary,
          recommended: index === 0,
          fit,
          partialBytes: partial,
          enoughDisk:
            hardware.freeDiskBytes === null ||
            hardware.freeDiskBytes >= model.sizeBytes - partial + DISK_MARGIN_BYTES
        }
      })
    }
  })

  ipcMain.handle(IPC.downloadModel, async (event, id: unknown): Promise<DownloadResult> => {
    // Only ids from the built-in list are accepted; the renderer never supplies a URL.
    const model = typeof id === 'string' ? findCatalogModel(id) : undefined
    if (!model) {
      return { ok: false, code: 'unknown_model', message: 'That model is not in the list.' }
    }
    if (pendingDownload) {
      return { ok: false, code: 'in_progress', message: 'A download is already running.' }
    }

    const controller = new AbortController()
    pendingDownload = controller
    // A multi-gigabyte download should not be cut short by the computer going to sleep.
    const blocker = powerSaveBlocker.start('prevent-app-suspension')
    try {
      await downloadFile({
        url: downloadUrl(model),
        destination: modelPath(model),
        sizeBytes: model.sizeBytes,
        sha256: model.sha256,
        signal: controller.signal,
        onProgress: (phase, receivedBytes, totalBytes) => {
          if (event.sender.isDestroyed()) return
          const progress: DownloadProgress = { modelId: model.id, phase, receivedBytes, totalBytes }
          event.sender.send(IPC.modelDownloadProgress, progress)
        }
      })
      const installed = setActiveModel(model)
      // Mail may already be waiting for a model.
      startAnalysis()
      return { ok: true, model: installed }
    } catch (err) {
      if (err instanceof DownloadError) {
        return { ok: false, code: err.code, message: err.message }
      }
      console.error('Unexpected error while downloading a model:', err)
      return {
        ok: false,
        code: 'unknown',
        message: err instanceof Error ? err.message : 'Something went wrong.'
      }
    } finally {
      powerSaveBlocker.stop(blocker)
      pendingDownload = null
    }
  })

  ipcMain.handle(IPC.cancelModelDownload, (): void => {
    pendingDownload?.abort()
  })
}
