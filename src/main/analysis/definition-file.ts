import { readFileSync, statSync } from 'node:fs'
import type { ImportResult } from '../../shared/analysis'
import { validateDefinition, type Definition } from '../../shared/schema'

// A set of questions as a file, for keeping a copy or passing one on. Pure
// Node, no Electron, so it can be tested.

/** A definition is a few kilobytes; a file far bigger than that is not one. */
const MAX_IMPORT_BYTES = 1024 * 1024
/** Marks a file as a set of questions exported from this app. */
const EXPORT_KIND = 'inhouse-questions'

/** The text of an exported file. */
export function definitionFile(definition: Definition): string {
  return `${JSON.stringify({ kind: EXPORT_KIND, version: 1, definition }, null, 2)}\n`
}

/** A definition from a file someone exported, checked like one typed in by hand. */
export function readDefinitionFile(path: string): ImportResult {
  try {
    if (statSync(path).size > MAX_IMPORT_BYTES) {
      return { ok: false, message: 'That file is too big to be a set of questions.', errors: [] }
    }
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown
    const file = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>
    if (file.kind !== EXPORT_KIND) {
      return { ok: false, message: 'That file does not hold Inhouse questions.', errors: [] }
    }
    const result = validateDefinition(file.definition)
    return result.ok
      ? { ok: true, definition: result.definition }
      : { ok: false, message: 'The questions in that file are not valid.', errors: result.errors }
  } catch (err) {
    const message = err instanceof SyntaxError ? 'That file is not valid JSON.' : 'Could not read the file.'
    return { ok: false, message, errors: [] }
  }
}
