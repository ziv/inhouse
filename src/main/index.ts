import { join } from 'node:path'
import { app, BrowserWindow, nativeImage, shell } from 'electron'
import { registerIpcHandlers } from './ipc'
import { registerBrowseIpcHandlers } from './mail/browse-ipc'
import { registerMailIpcHandlers, resumeInterruptedSyncs } from './mail/ipc'
import { checkAnswersAtStartup, registerAnalysisIpcHandlers, startAnalysis } from './analysis/ipc'
import { registerModelIpcHandlers } from './models/ipc'

const DEV_SERVER_URL = process.env.ELECTRON_RENDERER_URL

/**
 * A packaged app carries its icon; one run from source would show Electron's.
 * On macOS the Dock is given the project's own icon instead, when it is there.
 */
function useProjectIcon(): void {
  if (app.isPackaged || process.platform !== 'darwin') return
  const icon = nativeImage.createFromPath(join(__dirname, '../../build/icon.png'))
  if (!icon.isEmpty()) app.dock?.setIcon(icon)
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 760,
    minHeight: 560,
    show: false,
    title: 'Inhouse',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  window.once('ready-to-show', () => window.show())

  // The window only ever shows the app itself. Links open in the system browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  // A message being read is shown in a frame; it must never load a page into it.
  window.webContents.on('will-frame-navigate', (event) => {
    // Filling the frame with the message itself is the one navigation allowed.
    if (!event.url.startsWith('about:')) event.preventDefault()
  })

  if (DEV_SERVER_URL) {
    void window.loadURL(DEV_SERVER_URL)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows()
    if (!window) return
    if (window.isMinimized()) window.restore()
    window.focus()
  })

  void app.whenReady().then(() => {
    // Before anything can ask for or about answers: are the stored ones still
    // those of the questions and the model in use?
    checkAnswersAtStartup()
    registerIpcHandlers()
    registerModelIpcHandlers()
    registerMailIpcHandlers()
    registerAnalysisIpcHandlers()
    registerBrowseIpcHandlers()
    useProjectIcon()
    createWindow()
    resumeInterruptedSyncs()
    startAnalysis()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
