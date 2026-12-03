import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { InstalledModel } from '../../shared/types'
import { CATALOG, findCatalogModel, type CatalogModel } from './catalog'
import { partialPath } from './download'

export function modelsDir(): string {
  const dir = join(app.getPath('userData'), 'models')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function modelPath(model: CatalogModel): string {
  return join(modelsDir(), model.file)
}

function activeFile(): string {
  return join(modelsDir(), 'active.json')
}

/**
 * A file only gets its final name after its checksum passed, so a file with
 * the right name and size is a complete, verified model.
 */
export function isInstalled(model: CatalogModel): boolean {
  try {
    return statSync(modelPath(model)).size === model.sizeBytes
  } catch {
    return false
  }
}

function toInstalled({ id, name, maker, sizeBytes }: CatalogModel): InstalledModel {
  return { id, name, maker, sizeBytes }
}

/** The model the app uses: the one last chosen, or any other complete one. */
export function getInstalledModel(): InstalledModel | null {
  let activeId: unknown
  try {
    if (existsSync(activeFile())) {
      activeId = (JSON.parse(readFileSync(activeFile(), 'utf8')) as { id?: unknown }).id
    }
  } catch {
    // An unreadable preference just falls back to whatever is on disk.
  }
  const active = typeof activeId === 'string' ? findCatalogModel(activeId) : undefined
  if (active && isInstalled(active)) return toInstalled(active)

  const any = CATALOG.find(isInstalled)
  return any ? toInstalled(any) : null
}

export function setActiveModel(model: CatalogModel): InstalledModel {
  writeFileSync(activeFile(), JSON.stringify({ id: model.id }, null, 2))
  return toInstalled(model)
}

/** Bytes kept from an unfinished download of this model. */
export function partialBytes(model: CatalogModel): number {
  try {
    return statSync(partialPath(modelPath(model))).size
  } catch {
    return 0
  }
}

/** Deletes a model's file and whatever is left of an unfinished download of it. */
export function removeModelFiles(model: CatalogModel): void {
  rmSync(modelPath(model), { force: true })
  rmSync(partialPath(modelPath(model)), { force: true })
}
