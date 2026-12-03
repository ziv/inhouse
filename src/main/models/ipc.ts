import { ipcMain, powerSaveBlocker } from 'electron'
import {
  IPC,
  type DeleteModelResult,
  type DownloadProgress,
  type DownloadResult,
  type HardwareSummary,
  type InstalledModel,
  type ModelLibrary,
  type ModelOption,
  type ModelRecommendations,
  type UseModelResult
} from '../../shared/types'
import { modelChanged, store as analysisStore } from '../analysis/runner'
import { CATALOG, downloadUrl, findCatalogModel, sourceUrl, type CatalogModel } from './catalog'
import { DownloadError, downloadFile } from './download'
import { detectHardware } from './hardware'
import { fitTest, recommendModels } from './recommend'
import {
  getInstalledModel,
  isInstalled,
  modelPath,
  modelsDir,
  partialBytes,
  removeModelFiles,
  setActiveModel
} from './store'

/** Free space to leave on the disk beyond the model itself. */
const DISK_MARGIN_BYTES = 500 * 1024 * 1024

let pendingDownload: AbortController | null = null
/** Id of the model being downloaded, while one is. */
let downloadingId: string | null = null

function toOption(
  model: CatalogModel,
  hardware: HardwareSummary,
  fit: 'good' | 'tight',
  recommended: boolean
): ModelOption {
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
    recommended,
    fit,
    partialBytes: partial,
    enoughDisk:
      hardware.freeDiskBytes === null ||
      hardware.freeDiskBytes >= model.sizeBytes - partial + DISK_MARGIN_BYTES
  }
}

export function registerModelIpcHandlers(): void {
  ipcMain.handle(IPC.getInstalledModel, (): InstalledModel | null => getInstalledModel())

  ipcMain.handle(IPC.getModelRecommendations, async (): Promise<ModelRecommendations> => {
    const hardware = await detectHardware(modelsDir())
    const { models, note } = recommendModels(hardware, CATALOG)
    return {
      hardware,
      note,
      options: models.map(({ model, fit }, index) => toOption(model, hardware, fit, index === 0))
    }
  })

  // Every model in the list, for choosing another one later on.
  ipcMain.handle(IPC.listModels, async (): Promise<ModelLibrary> => {
    const hardware = await detectHardware(modelsDir())
    const fits = fitTest(hardware)
    const suggested = recommendModels(hardware, CATALOG).models[0]?.model.id
    const activeId = getInstalledModel()?.id
    return {
      hardware,
      models: CATALOG.map((model) => ({
        ...toOption(model, hardware, fits(model) ? 'good' : 'tight', model.id === suggested),
        installed: isInstalled(model),
        active: model.id === activeId
      }))
    }
  })

  // Answers are kept per model: another model would answer differently, so
  // switching deletes them all, and only once the person has agreed to that.
  ipcMain.handle(IPC.useModel, (_event, id: unknown, confirmDelete: unknown): UseModelResult => {
    const model = typeof id === 'string' ? findCatalogModel(id) : undefined
    if (!model || !isInstalled(model)) {
      return { ok: false, reason: 'not_installed', message: 'That model is not downloaded.' }
    }
    const active = getInstalledModel()
    if (active?.id === model.id) return { ok: true, model: active }
    if (confirmDelete !== true && analysisStore().counts().analyzed > 0) {
      return { ok: false, reason: 'needs_confirmation', message: 'Switching deletes all answers.' }
    }
    const installed = setActiveModel(model)
    modelChanged()
    return { ok: true, model: installed }
  })

  ipcMain.handle(IPC.deleteModel, (_event, id: unknown): DeleteModelResult => {
    const model = typeof id === 'string' ? findCatalogModel(id) : undefined
    if (!model) return { ok: false, message: 'That model is not in the list.' }
    if (getInstalledModel()?.id === model.id) {
      return { ok: false, message: 'The model in use cannot be deleted. Switch to another one first.' }
    }
    if (downloadingId === model.id) {
      return { ok: false, message: 'That model is being downloaded. Pause the download first.' }
    }
    try {
      removeModelFiles(model)
      return { ok: true }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Could not delete the file.' }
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

    const inUse = getInstalledModel()
    const controller = new AbortController()
    pendingDownload = controller
    downloadingId = model.id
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
      // A download never replaces a model that is in use: switching deletes the
      // answers, which is a decision of its own (see useModel).
      if (inUse && inUse.id !== model.id) {
        const { id: modelId, name, maker, sizeBytes } = model
        return { ok: true, model: { id: modelId, name, maker, sizeBytes } }
      }
      const installed = setActiveModel(model)
      // Mail may already be waiting for a model.
      modelChanged()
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
      downloadingId = null
    }
  })

  ipcMain.handle(IPC.cancelModelDownload, (): void => {
    pendingDownload?.abort()
  })
}
