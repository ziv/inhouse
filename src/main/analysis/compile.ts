import { createHash } from 'node:crypto'
import {
  assemblePrompt,
  enabledFields,
  estimateCost,
  modelReadPart,
  type Answer,
  type Answers,
  type Definition,
  type Field,
  type TextField
} from '../../shared/schema'
import { describeMessage, skipReason, type MessageForAnalysis, type Prompt } from './prompt'

// Turns a definition into the three things asking the model needs: the
// instructions, the grammar its answer is held to, and the reader of that
// answer. Pure: no Electron and no model.
//
// The answer is plain "name: value" lines rather than JSON. Hebrew
// abbreviations such as ש"ח and בע"מ contain a double quote, which ends a JSON
// string early and corrupts everything after it; a line of free text has no
// such trap. Lines also cost fewer tokens, and tokens are what takes time.

/**
 * Bump whenever the parts of the prompt or the answer format that the app
 * itself writes change. Every stored answer is then redone.
 */
export const TEMPLATE_VERSION = 1

/** What the model process needs to hold an answer to the definition. */
export interface AnswerFormat {
  /** GBNF. */
  grammar: string
  /** The most tokens an answer may take. */
  maxTokens: number
  /** How much of the message text is read, in tokens. */
  bodyTokens: number
}

export interface CompiledDefinition {
  definition: Definition
  /** Identifies what the model is asked. Stored answers belong to exactly one. */
  fingerprint: string
  system: string
  format: AnswerFormat
  /** Null when the message should be asked about; otherwise why it is not. */
  skipReason(message: MessageForAnalysis): string | null
  buildPrompt(message: MessageForAnalysis, ownerEmail: string): Prompt
  /**
   * Reads the model's answer. Null when it is unusable, which with the grammar
   * in force only happens if the answer was cut short. `sentAt` is epoch ms.
   */
  parse(text: string, sentAt: number | null): Answers | null
}

export function fingerprintOf(definition: Definition): string {
  return createHash('sha256')
    .update(`${TEMPLATE_VERSION}\n${modelReadPart(definition)}`)
    .digest('hex')
    .slice(0, 32)
}

export function compileDefinition(definition: Definition): CompiledDefinition {
  const fields = enabledFields(definition)
  const textFields = fields.filter((field): field is TextField => field.type === 'text')
  const system = assemblePrompt(definition)
  return {
    definition,
    fingerprint: fingerprintOf(definition),
    system,
    format: {
      grammar: buildGrammar(fields),
      maxTokens: estimateCost(definition).maxWriteTokens,
      bodyTokens: definition.input.bodyTokens
    },
    skipReason: (message) => skipReason(message, definition.input.skip),
    buildPrompt: (message, ownerEmail) => ({
      system,
      ...describeMessage(message, ownerEmail, definition.input, textFields)
    }),
    parse: (text, sentAt) => parseAnswer(fields, text, sentAt)
  }
}

// ---- grammar

/** A piece of fixed text as a GBNF string. */
function literal(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function valueRule(field: Field): string {
  switch (field.type) {
    case 'choice':
      return field.options.map((option) => literal(option.name)).join(' | ')
    case 'text':
      return `[^\\n\\r]{1,${field.maxChars}}`
    case 'date':
      return '"none" | [0-9]{4} "-" [0-9]{2} "-" [0-9]{2}'
    case 'money':
      return '"none" | [0-9]{1,9} ("." [0-9]{1,2})? " " [A-Z]{3}'
    case 'number':
      return '"none" | "-"? [0-9]{1,9} ("." [0-9]{1,4})?'
    case 'yesno':
      return '"yes" | "no"'
  }
}

/**
 * One line per field, in order. Free text comes wherever the person put it;
 * putting it first makes the model read the message before it commits to the
 * closed answers.
 */
export function buildGrammar(fields: readonly Field[]): string {
  const root = fields
    .map((field, index) => `${literal(`${index === 0 ? '' : '\n'}${field.name}: `)} f${index}`)
    .join(' ')
    // A line break inside a GBNF string is written as an escape.
    .replace(/\n/g, '\\n')
  const rules = fields.map((field, index) => `f${index} ::= ${valueRule(field)}`)
  return [`root ::= ${root}`, ...rules].join('\n')
}

// ---- reading the answer

/** How far past the message's own date a date can plausibly be. */
const MAX_DATE_AHEAD_MS = 3 * 365 * 24 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** Codes models write that are not the official one. */
const CURRENCY_ALIASES: Record<string, string> = { NIS: 'ILS', SHK: 'ILS', US$: 'USD' }

function parseAnswer(fields: readonly Field[], text: string, sentAt: number | null): Answers | null {
  // Each line is found by its exact beginning, in order, so free text that
  // happens to contain another field's name cannot be mistaken for it.
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const answers: Answers = {}
  for (const [index, field] of fields.entries()) {
    const prefix = `${field.name}: `
    const line = lines[index]
    if (line === undefined || !line.startsWith(prefix)) return null
    const value = line.slice(prefix.length).trim()
    const answer = readValue(field, value, sentAt)
    if (answer === 'missing') return null
    if (answer) answers[field.id] = answer
  }
  return answers
}

/** An answer, null for "none", or 'missing' when a field that must be answered was not. */
function readValue(field: Field, value: string, sentAt: number | null): Answer | null | 'missing' {
  switch (field.type) {
    case 'choice': {
      const option = field.options.find((candidate) => candidate.name === value)
      return option ? { type: 'choice', optionId: option.id } : 'missing'
    }
    case 'text':
      return value ? { type: 'text', text: value } : 'missing'
    case 'yesno':
      return value === 'yes' || value === 'no' ? { type: 'yesno', value: value === 'yes' } : 'missing'
    case 'date': {
      const date = readDate(value, field.notBeforeMessage ? sentAt : null)
      return date ? { type: 'date', date } : null
    }
    case 'money': {
      const match = /^(\d+(?:\.\d+)?) ([A-Z]{3})$/.exec(value)
      if (!match) return null
      const amount = Number(match[1])
      if (!Number.isFinite(amount) || amount <= 0) return null
      const code = match[2]!
      return { type: 'money', amount, currency: CURRENCY_ALIASES[code] ?? code }
    }
    case 'number': {
      if (!/^-?\d+(?:\.\d+)?$/.test(value)) return null
      const number = Number(value)
      return Number.isFinite(number) ? { type: 'number', value: number } : null
    }
  }
}

/**
 * A real calendar date, or null. With `sentAt`, also drops dates the model
 * invented: before the message was sent, or years after it.
 */
function readDate(value: string, sentAt: number | null): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  // Rejects dates that do not exist, such as the 31st of February.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null
  }
  if (sentAt !== null) {
    const time = date.getTime()
    if (time < sentAt - DAY_MS || time > sentAt + MAX_DATE_AHEAD_MS) return null
  }
  return match[0]
}
