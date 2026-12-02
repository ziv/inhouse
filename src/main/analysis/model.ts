import { join } from 'node:path'
import { app } from 'electron'
import { findCatalogModel } from '../models/catalog'
import { getInstalledModel, modelPath } from '../models/store'
import { ModelEngine } from './engine'

// Background analysis and questions about the mail use the same loaded model.
// Whoever needs it holds it; once nobody does, it is unloaded after a while,
// since it occupies several gigabytes of memory.

/** How long the model stays loaded with nothing to do, in case another question follows. */
const IDLE_UNLOAD_MS = 3 * 60_000

let engine: ModelEngine | null = null
let engineModelId: string | null = null
let holders = 0
let idleTimer: NodeJS.Timeout | null = null

export interface HeldModel {
  engine: ModelEngine
  /** Id of the model in the built-in list. */
  modelId: string
  /** Call when done with the model. Safe to call more than once. */
  release: () => void
}

/** The installed model, kept loaded until released. Null when no model is installed. */
export function holdModel(): HeldModel | null {
  const installed = getInstalledModel()
  const model = installed ? findCatalogModel(installed.id) : undefined
  if (!model) return null

  if (engine && engineModelId !== model.id) unload()
  if (!engine) {
    // The built worker sits next to this file's bundle.
    engine = new ModelEngine(join(__dirname, 'analysis-worker.js'), modelPath(model))
    engineModelId = model.id
  }
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  holders++

  let released = false
  return {
    engine,
    modelId: model.id,
    release: () => {
      if (released) return
      released = true
      if (--holders > 0) return
      idleTimer = setTimeout(unload, IDLE_UNLOAD_MS)
    }
  }
}

function unload(): void {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  engine?.stop()
  engine = null
  engineModelId = null
}

// Do not leave the model process behind when the app goes.
app.on('before-quit', unload)
