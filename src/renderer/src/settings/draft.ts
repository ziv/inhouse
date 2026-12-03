import {
  LIMITS,
  type Definition,
  type DisplaySettings,
  type Field,
  type FieldType,
  type Option
} from '../../../shared/schema'

// Small pure helpers for editing a definition. Every one returns a new value
// and leaves what it was given alone.

/** A short id that is never shown; answers are stored under it. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0')).join('').slice(0, 10)
}

/** `base`, or `base 2`, `base 3`… when that name is taken. Names are compared ignoring case. */
export function freeName(base: string, taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.trim().toLowerCase()))
  if (!used.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`
    if (!used.has(candidate.toLowerCase())) return candidate
  }
}

export const FIELD_TYPE_NAMES: Record<FieldType, string> = {
  choice: 'One of a list',
  text: 'Free text',
  date: 'A date',
  money: 'A sum of money',
  number: 'A number',
  yesno: 'Yes or no'
}

export function newOption(taken: readonly string[]): Option {
  return { id: newId(), name: freeName('value', taken), hint: '', color: 'gray', quiet: false }
}

/** The parts a field of this kind has beyond the common ones, with usual values. */
function partsOf(type: FieldType): object {
  switch (type) {
    case 'choice':
      return {
        options: [
          { id: newId(), name: 'yes', hint: '', color: 'green', quiet: false },
          { id: newId(), name: 'no', hint: '', color: 'gray', quiet: true }
        ]
      }
    case 'text':
      return { maxChars: 220, language: 'match' }
    case 'date':
      return { notBeforeMessage: false }
    default:
      return {}
  }
}

export function newField(type: FieldType, taken: readonly string[]): Field {
  return {
    id: newId(),
    type,
    name: freeName('question', taken),
    question: '',
    enabled: true,
    ...partsOf(type)
  } as Field
}

/** The same question, answered in another way. What only the old kind had is dropped. */
export function withType(field: Field, type: FieldType): Field {
  if (field.type === type) return field
  const { id, name, question, enabled } = field
  return { id, type, name, question, enabled, ...partsOf(type) } as Field
}

/** A copy to start a similar question from. Off, so adding it changes nothing by itself. */
export function duplicateField(field: Field, taken: readonly string[]): Field {
  const copy = structuredClone(field)
  copy.id = newId()
  copy.name = freeName(field.name || 'question', taken).slice(0, LIMITS.nameChars)
  copy.enabled = false
  if (copy.type === 'choice') for (const option of copy.options) option.id = newId()
  return copy
}

/** The list with the item at `index` moved one place up (-1) or down (1). */
export function moved<T>(list: readonly T[], index: number, by: -1 | 1): T[] {
  const to = index + by
  const next = [...list]
  if (to < 0 || to >= next.length) return next
  ;[next[index], next[to]] = [next[to]!, next[index]!]
  return next
}

export function replaceField(definition: Definition, field: Field): Definition {
  return {
    ...definition,
    fields: definition.fields.map((current) => (current.id === field.id ? field : current))
  }
}

export function removeField(definition: Definition, id: string): Definition {
  const display = definition.display
  return {
    ...definition,
    fields: definition.fields.filter((field) => field.id !== id),
    display: {
      listSummary: display.listSummary === id ? null : display.listSummary,
      listChips: display.listChips.filter((other) => other !== id),
      tallies: display.tallies.filter((other) => other !== id),
      chat: display.chat.filter((other) => other !== id)
    }
  }
}

/** Adds the field to, or takes it out of, one of the lists that say where answers show. */
export function shownIn(
  display: DisplaySettings,
  list: 'listChips' | 'tallies' | 'chat',
  id: string,
  on: boolean
): DisplaySettings {
  const without = display[list].filter((other) => other !== id)
  return { ...display, [list]: on ? [...without, id] : without }
}
