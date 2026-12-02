import type { ChatTurn, MailDetail, MailListItem } from '../../shared/mail'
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
}

/** Earlier turns beyond this many are dropped; each costs reading time again. */
const MAX_HISTORY_TURNS = 6
const MAX_TURN_CHARS = 1200

const SYSTEM_PROMPT = `You answer questions about the email of a mailbox owner.

You are given the messages that are on the owner's screen, one per line, newest first:
date | sender | category, what it asks for | due date | amount | subject - summary

Rules:
- Answer only from these lines and from the open message, if one is shown. If they do not contain the answer, say so plainly.
- For "how many" and "how much", use the totals you are given. Do not add numbers up yourself.
- When you point to a message, name its sender and date.
- Be brief. Answer in the language of the question.
- Write plain text. No Markdown: no asterisks, no headings.`

export function buildChatPrompt(input: {
  question: string
  history: ChatTurn[]
  items: MailListItem[]
  totals: MailTotals
  open: MailDetail | null
  now: Date
}): ChatPrompt {
  return {
    system: SYSTEM_PROMPT,
    history: input.history.slice(-MAX_HISTORY_TURNS).map((turn) => ({
      role: turn.role,
      text: turn.text.slice(0, MAX_TURN_CHARS)
    })),
    facts: describeFacts(input.totals, input.now),
    matching: input.totals.matching,
    rows: input.items.map(describeRow),
    open: input.open ? describeOpen(input.open) : null,
    question: input.question.trim()
  }
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function isoDay(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function describeFacts(totals: MailTotals, now: Date): string {
  const lines = [`Today is ${WEEKDAYS[now.getDay()]}, ${isoDay(now)}.`]
  if (totals.categories.length > 0) {
    lines.push(
      `Totals by category: ${totals.categories.map((c) => `${c.category} ${c.count}`).join(', ')}.`
    )
  }
  if (totals.amounts.length > 0) {
    const sums = totals.amounts.map(
      (a) => `${round(a.sum)} ${a.currency} in ${a.count} ${a.count === 1 ? 'message' : 'messages'}`
    )
    lines.push(`Totals of the amounts mentioned: ${sums.join('; ')}.`)
  }
  return lines.join('\n')
}

const round = (value: number): number => Math.round(value * 100) / 100

/** One message as one line. Parts that are empty are left out to save reading time. */
export function describeRow(item: MailListItem): string {
  const parts = [
    item.receivedAt === null ? 'unknown date' : isoDay(new Date(item.receivedAt)),
    item.sent ? 'sent by the owner' : senderName(item.from)
  ]
  const analysis = item.analysis
  if (analysis) {
    parts.push(analysis.action === 'none' ? analysis.category : `${analysis.category}, ${analysis.action}`)
    if (analysis.deadline) parts.push(`due ${analysis.deadline}`)
    if (analysis.amount !== null && analysis.currency) {
      parts.push(`${analysis.amount} ${analysis.currency}`)
    }
  }
  const subject = flat(item.subject ?? '(no subject)', 120)
  const about = flat(analysis?.summary ?? item.snippet, 220)
  parts.push(about ? `${subject} - ${about}` : subject)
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
