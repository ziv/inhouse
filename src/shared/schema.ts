// What the local model is asked about every message, as data the person using
// the app can edit. Shared by the main process (which asks and stores) and the
// window (which edits the definition and shows the answers).
//
// Pure functions only: no Node, no Electron, no DOM.

export type FieldType = 'choice' | 'text' | 'date' | 'money' | 'number' | 'yesno'

export const FIELD_TYPES: readonly FieldType[] = ['choice', 'text', 'date', 'money', 'number', 'yesno']

/** Colours an option can be shown in. Names, not CSS, so nothing unchecked reaches a style. */
export const OPTION_COLORS = ['gray', 'blue', 'green', 'amber', 'red', 'purple'] as const
export type OptionColor = (typeof OPTION_COLORS)[number]

export const TEXT_LANGUAGES = ['match', 'english', 'hebrew'] as const
export type TextLanguage = (typeof TEXT_LANGUAGES)[number]

interface FieldBase {
  /** Stable, generated once, never shown or edited. Answers are stored under it. */
  id: string
  /** Shown in the app and written in the prompt. Any language. */
  name: string
  /** What the model is told about this field. */
  question: string
  /** A field that is off is kept in the definition but not asked. */
  enabled: boolean
}

export interface Option {
  id: string
  /** What the model writes and the app shows. */
  name: string
  /** When to choose it. Read by the model. May be empty. */
  hint: string
  color: OptionColor
  /** Not shown as a chip in the list, for a value that means "nothing to see". */
  quiet: boolean
}

export interface ChoiceField extends FieldBase {
  type: 'choice'
  options: Option[]
}
export interface TextField extends FieldBase {
  type: 'text'
  maxChars: number
  /** 'match' writes in the language of the message. */
  language: TextLanguage
}
export interface DateField extends FieldBase {
  type: 'date'
  /** Drop a date earlier than the message itself. */
  notBeforeMessage: boolean
}
export interface MoneyField extends FieldBase {
  type: 'money'
}
export interface NumberField extends FieldBase {
  type: 'number'
}
export interface YesNoField extends FieldBase {
  type: 'yesno'
}

export type Field = ChoiceField | TextField | DateField | MoneyField | NumberField | YesNoField

export interface InputSettings {
  /** How much of the message text the model reads, in tokens. */
  bodyTokens: number
  /** Which hints about the message are offered next to its text. */
  hints: { bulk: boolean; gmailTab: boolean; starred: boolean; attachments: boolean }
  /** Mail that is stored but not asked about. */
  skip: { drafts: boolean; sent: boolean; chats: boolean }
}

/** Where answers appear on screen. Never read by the model, so changing it costs nothing. */
export interface DisplaySettings {
  /** The text field shown as the second line of a list row. */
  listSummary: string | null
  /** Fields shown as chips in a list row, in order. */
  listChips: string[]
  /** Choice fields counted on the status screen. */
  tallies: string[]
  /** Fields written into the one-line description the chat model reads. */
  chat: string[]
}

export interface Definition {
  /** Opening instructions: who the model is and how to judge. */
  instructions: string
  input: InputSettings
  /** In the order they are asked. */
  fields: Field[]
  display: DisplaySettings
}

// ---- answers

export type Answer =
  | { type: 'choice'; optionId: string }
  | { type: 'text'; text: string }
  | { type: 'date'; date: string }
  | { type: 'money'; amount: number; currency: string }
  | { type: 'number'; value: number }
  | { type: 'yesno'; value: boolean }

/** The model's answers about one message, by field id. A field answered "none" is absent. */
export type Answers = Record<string, Answer>

// ---- limits

export const LIMITS = {
  minEnabledFields: 1,
  maxEnabledFields: 12,
  /** Fields that are off count here too, so the definition cannot grow without bound. */
  maxFields: 40,
  minOptions: 2,
  maxOptions: 24,
  nameChars: 40,
  questionChars: 400,
  hintChars: 400,
  instructionsChars: 1500,
  /** The assembled instructions the model reads for every message. */
  promptChars: 6000,
  minBodyTokens: 200,
  maxBodyTokens: 1500,
  minTextChars: 20,
  maxTextChars: 400
} as const

export interface DefinitionError {
  /** Where the problem is: "instructions", "fields", or "field:<id>". */
  where: string
  message: string
}

export type ValidationResult =
  | { ok: true; definition: Definition }
  | { ok: false; errors: DefinitionError[] }

// ---- reading a definition that may have any shape

const ID_FORM = /^[A-Za-z0-9_-]{1,40}$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** One line of text: no line breaks or other control characters, no padding. */
function oneLine(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim()
    : ''
}

function paragraph(value: unknown): string {
  return typeof value === 'string'
    ? value
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
        .trim()
    : ''
}

function whole(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
}

const flag = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback

/**
 * Checks a definition from anywhere (the window, a file, the database) and
 * returns a tidy copy: unknown keys dropped, text trimmed, display settings
 * pointing only at fields that exist.
 */
export function validateDefinition(raw: unknown): ValidationResult {
  const errors: DefinitionError[] = []
  const fail = (where: string, message: string): void => void errors.push({ where, message })

  if (!isRecord(raw)) return { ok: false, errors: [{ where: 'fields', message: 'Not a definition.' }] }

  const instructions = paragraph(raw.instructions)
  if (!instructions) fail('instructions', 'The instructions are empty.')
  if (instructions.length > LIMITS.instructionsChars) {
    fail('instructions', `The instructions are longer than ${LIMITS.instructionsChars} characters.`)
  }

  const input = readInput(raw.input, fail)

  const fields: Field[] = []
  const rawFields = Array.isArray(raw.fields) ? raw.fields : []
  if (rawFields.length > LIMITS.maxFields) fail('fields', `There are more than ${LIMITS.maxFields} questions.`)
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const item of rawFields.slice(0, LIMITS.maxFields)) {
    if (!isRecord(item)) {
      fail('fields', 'A question is not in the right form.')
      continue
    }
    const id = typeof item.id === 'string' && ID_FORM.test(item.id) ? item.id : ''
    if (!id || ids.has(id)) {
      fail('fields', 'A question has a missing or repeated id.')
      continue
    }
    ids.add(id)
    const field = readField(id, item, fail)
    if (!field) continue
    const key = field.name.toLowerCase()
    if (field.name && names.has(key)) fail(`field:${id}`, `Two questions are named "${field.name}".`)
    names.add(key)
    fields.push(field)
  }

  const enabled = fields.filter((field) => field.enabled)
  if (enabled.length < LIMITS.minEnabledFields) fail('fields', 'At least one question has to be on.')
  if (enabled.length > LIMITS.maxEnabledFields) {
    fail('fields', `No more than ${LIMITS.maxEnabledFields} questions can be on at once.`)
  }

  const definition: Definition = { instructions, input, fields, display: readDisplay(raw.display, fields) }
  if (errors.length === 0 && assemblePrompt(definition).length > LIMITS.promptChars) {
    fail(
      'fields',
      `Together, the instructions, questions and explanations are longer than ${LIMITS.promptChars} characters. The model reads all of it for every message.`
    )
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, definition }
}

function readInput(raw: unknown, fail: (where: string, message: string) => void): InputSettings {
  const input = isRecord(raw) ? raw : {}
  const hints = isRecord(input.hints) ? input.hints : {}
  const skip = isRecord(input.skip) ? input.skip : {}
  const bodyTokens = whole(input.bodyTokens, DEFAULT_INPUT.bodyTokens)
  if (bodyTokens < LIMITS.minBodyTokens || bodyTokens > LIMITS.maxBodyTokens) {
    fail(
      'input',
      `The amount of message text has to be between ${LIMITS.minBodyTokens} and ${LIMITS.maxBodyTokens} tokens.`
    )
  }
  return {
    bodyTokens,
    hints: {
      bulk: flag(hints.bulk, true),
      gmailTab: flag(hints.gmailTab, true),
      starred: flag(hints.starred, true),
      attachments: flag(hints.attachments, true)
    },
    skip: {
      drafts: flag(skip.drafts, true),
      sent: flag(skip.sent, true),
      chats: flag(skip.chats, true)
    }
  }
}

export const DEFAULT_INPUT: InputSettings = {
  bodyTokens: 600,
  hints: { bulk: true, gmailTab: true, starred: true, attachments: true },
  skip: { drafts: true, sent: true, chats: true }
}

function readField(
  id: string,
  raw: Record<string, unknown>,
  fail: (where: string, message: string) => void
): Field | null {
  const where = `field:${id}`
  const type = FIELD_TYPES.find((candidate) => candidate === raw.type)
  if (!type) {
    fail(where, 'A question has an unknown kind of answer.')
    return null
  }
  const name = oneLine(raw.name)
  const label = name || 'A question'
  if (!name) fail(where, 'A question has no name.')
  if (name.length > LIMITS.nameChars) fail(where, `"${label}": the name is longer than ${LIMITS.nameChars} characters.`)
  if (name.includes(':')) fail(where, `"${label}": the name cannot contain a colon.`)

  const question = paragraph(raw.question).replace(/\s*\n\s*/g, ' ')
  if (!question) fail(where, `"${label}": the question is empty.`)
  if (question.length > LIMITS.questionChars) {
    fail(where, `"${label}": the question is longer than ${LIMITS.questionChars} characters.`)
  }

  const base = { id, name, question, enabled: flag(raw.enabled, true) }
  switch (type) {
    case 'choice':
      return { ...base, type, options: readOptions(raw.options, where, label, fail) }
    case 'text': {
      const maxChars = whole(raw.maxChars, 220)
      if (maxChars < LIMITS.minTextChars || maxChars > LIMITS.maxTextChars) {
        fail(
          where,
          `"${label}": the longest answer has to be between ${LIMITS.minTextChars} and ${LIMITS.maxTextChars} characters.`
        )
      }
      const language = TEXT_LANGUAGES.find((candidate) => candidate === raw.language) ?? 'match'
      return { ...base, type, maxChars, language }
    }
    case 'date':
      return { ...base, type, notBeforeMessage: flag(raw.notBeforeMessage, false) }
    default:
      return { ...base, type }
  }
}

function readOptions(
  raw: unknown,
  where: string,
  label: string,
  fail: (where: string, message: string) => void
): Option[] {
  const options: Option[] = []
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!isRecord(item)) continue
    const id = typeof item.id === 'string' && ID_FORM.test(item.id) ? item.id : ''
    if (!id || ids.has(id)) {
      fail(where, `"${label}": a value has a missing or repeated id.`)
      continue
    }
    ids.add(id)
    const name = oneLine(item.name)
    if (!name) fail(where, `"${label}": a value has no name.`)
    if (name.length > LIMITS.nameChars) {
      fail(where, `"${label}": the value "${name}" is longer than ${LIMITS.nameChars} characters.`)
    }
    const key = name.toLowerCase()
    if (name && names.has(key)) fail(where, `"${label}": two values are named "${name}".`)
    names.add(key)
    const hint = paragraph(item.hint).replace(/\s*\n\s*/g, ' ')
    if (hint.length > LIMITS.hintChars) {
      fail(where, `"${label}": the explanation of "${name}" is longer than ${LIMITS.hintChars} characters.`)
    }
    options.push({
      id,
      name,
      hint,
      color: OPTION_COLORS.find((candidate) => candidate === item.color) ?? 'gray',
      quiet: flag(item.quiet, false)
    })
  }
  if (options.length < LIMITS.minOptions) fail(where, `"${label}": needs at least ${LIMITS.minOptions} values.`)
  if (options.length > LIMITS.maxOptions) fail(where, `"${label}": has more than ${LIMITS.maxOptions} values.`)
  return options
}

function readDisplay(raw: unknown, fields: readonly Field[]): DisplaySettings {
  const display = isRecord(raw) ? raw : {}
  const byId = new Map(fields.map((field) => [field.id, field]))
  const pick = (value: unknown, allowed: (field: Field) => boolean): string[] => {
    const seen = new Set<string>()
    const chosen: string[] = []
    for (const id of Array.isArray(value) ? value : []) {
      const field = typeof id === 'string' ? byId.get(id) : undefined
      if (!field || seen.has(field.id) || !allowed(field)) continue
      seen.add(field.id)
      chosen.push(field.id)
    }
    return chosen
  }
  const summary = typeof display.listSummary === 'string' ? byId.get(display.listSummary) : undefined
  return {
    listSummary: summary?.type === 'text' ? summary.id : null,
    listChips: pick(display.listChips, (field) => field.type !== 'text'),
    tallies: pick(display.tallies, (field) => field.type === 'choice'),
    chat: pick(display.chat, () => true)
  }
}

// ---- what the model reads

export function enabledFields(definition: Definition): Field[] {
  return definition.fields.filter((field) => field.enabled)
}

/** What the app adds to a question so the model knows the form of the answer. */
function answerForm(field: Field): string {
  switch (field.type) {
    case 'date':
      return ' Answer with a date as YYYY-MM-DD, or none.'
    case 'money':
      return ' Answer with a number and a three-letter currency code such as 120.50 ILS or 30 USD, or none.'
    case 'number':
      return ' Answer with a number, or none.'
    case 'yesno':
      return ' Answer yes or no.'
    default:
      return ''
  }
}

/**
 * The instructions the model is given for every message: the person's opening
 * text, then one entry per question that is on. The person writes the parts;
 * this puts them together.
 */
export function assemblePrompt(definition: Definition): string {
  const lines = [definition.instructions.trim(), '', 'Answer in exactly this form:', '']
  for (const field of enabledFields(definition)) {
    lines.push(`${field.name}: ${field.question}${answerForm(field)}`)
    if (field.type === 'choice') {
      for (const option of field.options) {
        lines.push(option.hint ? `  ${option.name} - ${option.hint}` : `  ${option.name}`)
      }
    }
  }
  return lines.join('\n')
}

/**
 * Everything in a definition that the model reads or writes, as one canonical
 * string. Two definitions with the same string get the same answers, so the
 * stored answers stay valid; any difference means they have to be redone.
 */
export function modelReadPart(definition: Definition): string {
  return JSON.stringify({
    instructions: definition.instructions,
    input: {
      bodyTokens: definition.input.bodyTokens,
      hints: [
        definition.input.hints.bulk,
        definition.input.hints.gmailTab,
        definition.input.hints.starred,
        definition.input.hints.attachments
      ],
      skip: [definition.input.skip.drafts, definition.input.skip.sent, definition.input.skip.chats]
    },
    fields: enabledFields(definition).map((field) => {
      const base = [field.id, field.type, field.name, field.question] as unknown[]
      if (field.type === 'choice') base.push(field.options.map((o) => [o.id, o.name, o.hint]))
      if (field.type === 'text') base.push(field.maxChars, field.language)
      if (field.type === 'date') base.push(field.notBeforeMessage)
      return base
    })
  })
}

/** Whether saving `next` in place of `current` makes the stored answers invalid. */
export function changesAnswers(current: Definition, next: Definition): boolean {
  return modelReadPart(current) !== modelReadPart(next)
}

// ---- cost

/** Roughly how many tokens a model spends on a piece of text. Hebrew costs about twice as much per letter. */
export function estimateTokens(text: string): number {
  let tokens = 0
  for (const char of text) tokens += /[\u0590-\u05ff\u0600-\u06ff]/.test(char) ? 0.6 : 0.27
  return Math.ceil(tokens)
}

/** The longest answer a field can be given, in characters. */
function longestAnswer(field: Field): number {
  switch (field.type) {
    case 'choice':
      return Math.max(4, ...field.options.map((option) => option.name.length))
    case 'text':
      return field.maxChars
    case 'date':
      return 10
    case 'money':
      return 16
    case 'number':
      return 12
    case 'yesno':
      return 3
  }
}

export interface DefinitionCost {
  /** Tokens the model reads for a message of typical length, before it answers. */
  readTokens: number
  /** Tokens of a typical answer. */
  writeTokens: number
  /** The most tokens an answer may take; what the model is allowed to write. */
  maxWriteTokens: number
}

/** Tokens of the lines about the message itself (owner, date, sender, subject, notes). */
const HEAD_TOKENS = 220

export function estimateCost(definition: Definition): DefinitionCost {
  const fields = enabledFields(definition)
  let typical = 0
  let longest = 0
  for (const field of fields) {
    const key = estimateTokens(`${field.name}: `) + 1
    const value = longestAnswer(field)
    // In the script that costs most, a letter can be a token of its own; an
    // answer is allowed to be that long. The grammar ends the answer long
    // before this in practice, so the allowance costs nothing.
    longest += key + value + 2
    typical += key + Math.ceil((field.type === 'text' ? value * 0.45 : value) * 0.4) + 1
  }
  return {
    readTokens: estimateTokens(assemblePrompt(definition)) + HEAD_TOKENS + definition.input.bodyTokens,
    writeTokens: typical,
    maxWriteTokens: Math.min(2000, Math.max(64, longest))
  }
}

/** Seconds a message takes, from how fast a model reads and writes. */
export function estimateSeconds(cost: DefinitionCost, readPerSecond = 265, writePerSecond = 20): number {
  return cost.readTokens / readPerSecond + cost.writeTokens / writePerSecond
}

// ---- helpers for building and showing

export function findField(definition: Definition, id: string): Field | undefined {
  return definition.fields.find((field) => field.id === id)
}

export function optionName(field: Field, optionId: string): string {
  if (field.type !== 'choice') return optionId
  return field.options.find((option) => option.id === optionId)?.name ?? optionId
}

/** An answer as short text, for a chip, a list or a line the chat model reads. */
export function answerText(field: Field, answer: Answer): string {
  switch (answer.type) {
    case 'choice':
      return optionName(field, answer.optionId)
    case 'text':
      return answer.text
    case 'date':
      return answer.date
    case 'money':
      return `${answer.amount} ${answer.currency}`
    case 'number':
      return String(answer.value)
    case 'yesno':
      return answer.value ? 'yes' : 'no'
  }
}
