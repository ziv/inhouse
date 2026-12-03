import type { ChatSettings } from '../../shared/analysis'
import type { ChatTurn, MailDetail, MailListItem } from '../../shared/mail'
import { answerText, type Definition, type Field } from '../../shared/schema'
import type { MailTotals } from '../mail/browse'
import { messageText } from './prompt'

// Builds what the model reads when it is asked a question about the mail.
// Pure functions: no Electron, no model.

/** A question for the model, with the mail it is about. */
export interface ChatPrompt {
  system: string
  /** Earlier turns of the conversation, oldest first. */
  history: ChatTurn[]
  /** Today's date and the totals over all matching mail. */
  facts: string
  /** How many messages the filter matches in all. */
  matching: number
  /** One line per message, newest first. The model process keeps as many as fit. */
  rows: string[]
  /** The message open on screen, in full, when there is one. */
  open: string | null
  question: string
  /** Tokens of message lines to read, of the open message, and of the answer at most. */
  rowsTokens: number
  openTokens: number
  answerTokens: number
}

/** Earlier turns beyond this many are dropped; each costs reading time again. */
const MAX_HISTORY_TURNS = 6
const MAX_TURN_CHARS = 1200

/** The questions whose answers the conversation is given, in the order the person chose. */
function chatFields(definition: Definition): Field[] {
  return definition.display.chat.flatMap((id) => {
    const field = definition.fields.find((candidate) => candidate.id === id)
    return field?.enabled ? [field] : []
  })
}

/**
 * What the chat model is told: the person's own instructions, then how the
 * lines it is given are laid out, which follows from the definition.
 */
export function chatSystemPrompt(definition: Definition, settings: ChatSettings): string {
  const fields = chatFields(definition)
  const about = fields.find((field) => field.type === 'text')
  const marks = fields.filter((field) => field !== about).map((field) => field.name)
  const layout = [
    'date',
    'sender',
    ...(marks.length > 0 ? [`what was noted about it (${marks.join(', ')})`] : []),
    about ? `subject - ${about.name}` : 'subject - preview'
  ]
  return [
    settings.instructions,
    '',
    "You are given the messages that are on the owner's screen, one per line, newest first:",
    layout.join(' | ')
  ].join('\n')
}

export function buildChatPrompt(input: {
  question: string
  history: ChatTurn[]
  items: MailListItem[]
  totals: MailTotals
  open: MailDetail | null
  now: Date
  definition: Definition
  settings: ChatSettings
}): ChatPrompt {
  const fields = chatFields(input.definition)
  return {
    system: chatSystemPrompt(input.definition, input.settings),
    history: input.history.slice(-MAX_HISTORY_TURNS).map((turn) => ({
      role: turn.role,
      text: turn.text.slice(0, MAX_TURN_CHARS)
    })),
    facts: describeFacts(input.totals, input.definition, input.now),
    matching: input.totals.matching,
    rows: input.items.map((item) => describeRow(item, fields)),
    open: input.open ? describeOpen(input.open) : null,
    question: input.question.trim(),
    rowsTokens: input.settings.rowsTokens,
    openTokens: input.settings.openTokens,
    answerTokens: input.settings.answerTokens
  }
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function isoDay(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function describeFacts(totals: MailTotals, definition: Definition, now: Date): string {
  const lines = [`Today is ${WEEKDAYS[now.getDay()]}, ${isoDay(now)}.`]
  const field = (id: string): Field | undefined =>
    definition.fields.find((candidate) => candidate.id === id)

  for (const counted of totals.counts) {
    const of = field(counted.fieldId)
    if (!of) continue
    const parts = counted.values.map(({ value, count }) => {
      const name =
        of.type === 'choice'
          ? (of.options.find((option) => option.id === value)?.name ?? value)
          : value
      return `${name} ${count}`
    })
    lines.push(`Totals by ${of.name}: ${parts.join(', ')}.`)
  }
  for (const summed of totals.sums) {
    const of = field(summed.fieldId)
    if (!of) continue
    const parts = summed.sums.map(
      (a) => `${round(a.sum)} ${a.currency} in ${a.count} ${a.count === 1 ? 'message' : 'messages'}`
    )
    lines.push(`Totals of ${of.name}: ${parts.join('; ')}.`)
  }
  return lines.join('\n')
}

const round = (value: number): number => Math.round(value * 100) / 100

/**
 * One message as one line. Parts that are empty, and answers the person marked
 * as nothing to see, are left out to save reading time.
 */
export function describeRow(item: MailListItem, fields: readonly Field[]): string {
  const parts = [
    item.receivedAt === null ? 'unknown date' : isoDay(new Date(item.receivedAt)),
    item.sent ? 'sent by the owner' : senderName(item.from)
  ]
  const answers = item.answers ?? {}
  const about = fields.find((field) => field.type === 'text')
  const marks: string[] = []
  for (const field of fields) {
    const answer = answers[field.id]
    if (!answer || field === about) continue
    if (answer.type === 'choice' && field.type === 'choice') {
      const option = field.options.find((candidate) => candidate.id === answer.optionId)
      if (!option || option.quiet) continue
    }
    marks.push(`${field.name}: ${flat(answerText(field, answer), 220)}`)
  }
  if (marks.length > 0) parts.push(marks.join(', '))

  const subject = flat(item.subject ?? '(no subject)', 120)
  const summary = about ? answers[about.id] : undefined
  const text = flat(summary?.type === 'text' ? summary.text : item.snippet, 220)
  parts.push(text ? `${subject} - ${text}` : subject)
  return parts.join(' | ')
}

function describeOpen(message: MailDetail): string {
  const lines = ['The message open on the screen:']
  if (message.from) lines.push(`From: ${flat(message.from, 200)}`)
  if (message.to) lines.push(`To: ${flat(message.to, 200)}`)
  if (message.receivedAt !== null) lines.push(`Date: ${isoDay(new Date(message.receivedAt))}`)
  lines.push(`Subject: ${flat(message.subject ?? '(no subject)', 200)}`)
  if (message.attachments.length > 0) {
    lines.push(`Attached: ${message.attachments.map((a) => a.filename).slice(0, 5).join(', ')}`)
  }
  const text = messageText({
    accountId: message.accountId,
    id: message.id,
    internalDate: message.receivedAt,
    labelIds: [],
    subject: message.subject,
    from: message.from,
    to: message.to,
    cc: message.cc,
    headers: [],
    bodyText: message.bodyText,
    bodyHtml: message.bodyHtml,
    attachments: message.attachments
  })
  lines.push('', text || '(no text)')
  return lines.join('\n')
}

/** The name part of a From header, or the address when there is no name. */
export function senderName(from: string | null): string {
  if (!from) return 'unknown sender'
  const name = from
    .replace(/<[^>]*>/, '')
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\\"/g, '"')
  return flat(name || from.replace(/[<>]/g, ''), 60)
}

function flat(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}
