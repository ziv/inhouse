import { writeFileSync } from 'node:fs'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import {
  readChatSettings,
  type AnalysisStatus,
  type AnalyzedMessage,
  type ChatSettings,
  type ExportResult,
  type ImportResult,
  type SaveDefinitionResult,
  type TryEvent
} from '../../shared/analysis'
import { validateDefinition, type Definition } from '../../shared/schema'
import { IPC } from '../../shared/types'
import { definitionFile, readDefinitionFile } from './definition-file'
import {
  cancelTry,
  currentDefinition,
  dismissNotice,
  pauseAnalysis,
  resumeAnalysis,
  saveDefinition,
  status,
  store,
  tryDefinition
} from './runner'

export {
  broadcast as broadcastAnalysis,
  checkAnswersAtStartup,
  mailArrived,
  modelChanged,
  startAnalysis,
  stopForMailRemoval
} from './runner'

const RECENT_LIMIT = 30

export function registerAnalysisIpcHandlers(): void {
  ipcMain.handle(IPC.getAnalysisStatus, (): AnalysisStatus => status())

  ipcMain.handle(IPC.getRecentAnalyses, (): AnalyzedMessage[] =>
    store().recent(RECENT_LIMIT, currentDefinition())
  )

  ipcMain.handle(IPC.pauseAnalysis, (): void => pauseAnalysis())
  ipcMain.handle(IPC.resumeAnalysis, (): void => resumeAnalysis())
  ipcMain.handle(IPC.dismissAnalysisNotice, (): void => dismissNotice())

  ipcMain.handle(IPC.getDefinition, (): Definition => currentDefinition())

  ipcMain.handle(
    IPC.saveDefinition,
    (_event, draft: unknown, confirmDelete: unknown): SaveDefinitionResult =>
      saveDefinition(draft, confirmDelete === true)
  )

  ipcMain.handle(IPC.tryDefinition, (event, draft: unknown): number => {
    const target = event.sender
    return tryDefinition(draft, (result: TryEvent) => {
      if (!target.isDestroyed()) target.send(IPC.tryEvent, result)
    })
  })

  ipcMain.handle(IPC.cancelTry, (): void => cancelTry())

  ipcMain.handle(IPC.exportDefinition, async (event, draft: unknown): Promise<ExportResult> => {
    const result = validateDefinition(draft)
    if (!result.ok) {
      return { ok: false, message: result.errors[0]?.message ?? 'The questions are not valid.' }
    }
    const window = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Export questions',
      defaultPath: 'inhouse-questions.json',
      filters: [{ name: 'Inhouse questions', extensions: ['json'] }]
    }
    const chosen = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options)
    if (chosen.canceled || !chosen.filePath) return { ok: false, message: null }
    try {
      writeFileSync(chosen.filePath, definitionFile(result.definition))
      return { ok: true, path: chosen.filePath }
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Could not write the file.' }
    }
  })

  // Reads a file into a definition for the editor. Nothing is saved or asked
  // until the person saves it there, with the same warning as any other change.
  ipcMain.handle(IPC.importDefinition, async (event): Promise<ImportResult> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: 'Import questions',
      properties: ['openFile' as const],
      filters: [{ name: 'Inhouse questions', extensions: ['json'] }]
    }
    const chosen = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    const path = chosen.filePaths[0]
    if (chosen.canceled || !path) return { ok: false, message: null, errors: [] }
    return readDefinitionFile(path)
  })

  ipcMain.handle(IPC.getChatSettings, (): ChatSettings => store().loadChatSettings())

  ipcMain.handle(IPC.saveChatSettings, (_event, raw: unknown): ChatSettings => {
    const settings = readChatSettings(raw)
    store().saveChatSettings(settings)
    return settings
  })
}
