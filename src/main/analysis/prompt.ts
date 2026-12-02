// Turns a stored message into what the model reads. Pure functions, no
// Electron and no model, so the wording can be tested on its own.

/** Bump whenever the questions, the wording or the input change, so old answers are redone. */
export const PROMPT_VERSION = 1

/** The stored fields of a message that the prompt is built from. */
export interface MessageForAnalysis {
  accountId: string
  id: string
  /** Epoch ms, when Gmail received it. */
  internalDate: number | null
  labelIds: string[]
  subject: string | null
  from: string | null
  to: string | null
  cc: string | null
  headers: { name: string; value: string }[]
  bodyText: string | null
  bodyHtml: string | null
  attachments: { filename: string }[]
}

export interface Prompt {
  system: string
  /** Who, when, what about: always sent in full. */
  head: string
  /** The cleaned message text. The model process shortens it to fit, counted in tokens. */
  body: string
}

/** The body is cut to this before it is counted in tokens, only to bound the work. */
const MAX_BODY_CHARS = 6000
const MAX_HEADER_CHARS = 200

const SYSTEM_PROMPT = `You sort one email for the owner of a mailbox. Judge only from the email shown and answer in exactly this form:

summary: one short sentence saying what the email is about and what it wants from the owner. Do not start with "This email" or "The email".
category: one of
  personal - from a person, about private life, family or friends
  work - from a person, about a job, clients, colleagues or studies
  transaction - a receipt, order, shipping, booking or payment confirmation
  bill - a request to pay: an invoice, a bill or a payment reminder
  account - a security alert, sign-in code, password or account notice from a service
  newsletter - articles or updates the owner subscribed to
  promotion - marketing, offers and sales
  social - a notification from a social network or a community
  other - none of the above
action: what the owner has to do
  reply - a person is waiting for an answer
  do - something else is required: pay, sign, confirm, book or fill in
  read - the owner would want to read it: news from a person, a security alert, an issue of a newsletter
  none - nothing to do and no need to read: ads, receipts, shipping updates, sign-in codes, routine notifications
deadline: the date the owner must act by, as YYYY-MM-DD, only if the email gives one. For a weekday or "tomorrow", take the date from the Calendar line. Otherwise none.
amount: the total sum of money the email is about, as a number and a three-letter currency code such as 120.50 ILS or 30 USD. Otherwise none.
importance: high if missing it has a real cost or a person close to the owner is waiting; low for bulk mail that can be ignored; otherwise normal.`

/** Why a message is recorded without asking the model, or null when it should be asked. */
export function skipReason(message: MessageForAnalysis): string | null {
  const labels = new Set(message.labelIds)
  // Mail the owner wrote is kept for working out what has been answered, not sorted.
  if (labels.has('DRAFT')) return 'draft'
  if (labels.has('SENT') && !labels.has('INBOX')) return 'sent'
  if (labels.has('CHAT')) return 'chat'
  return null
}

export function buildPrompt(message: MessageForAnalysis, ownerEmail: string): Prompt {
  const body = messageText(message)
  const language = isMostlyHebrew(`${message.subject ?? ''}\n${body.slice(0, 1500)}`)
    ? 'Hebrew'
    : 'English'

  const lines = [`Mailbox owner: ${ownerEmail}`]
  if (message.internalDate !== null) {
    lines.push(`Sent: ${describeDate(message.internalDate)}`)
    lines.push(`Calendar: ${comingDays(message.internalDate)}`)
  }
  if (message.from) lines.push(`From: ${clip(message.from)}`)
  if (message.to) lines.push(`To: ${clip(message.to)}`)
  if (message.cc) lines.push(`Cc: ${clip(message.cc)}`)
  lines.push(`Subject: ${clip(message.subject ?? '(none)')}`)
  const notes = signals(message)
  if (notes.length > 0) lines.push(`Notes: ${notes.join('; ')}`)
  lines.push(`Write the summary in ${language}.`)

  return { system: SYSTEM_PROMPT, head: lines.join('\n'), body: body || '(no text)' }
}

/** What is known about the message without reading it, offered to the model as hints. */
function signals(message: MessageForAnalysis): string[] {
  const header = (name: string): string | undefined =>
    message.headers.find((h) => h.name.toLowerCase() === name)?.value
  const notes: string[] = []

  const precedence = header('precedence')?.toLowerCase()
  if (
    header('list-unsubscribe') ||
    header('list-id') ||
    precedence === 'bulk' ||
    precedence === 'list'
  ) {
    notes.push('sent in bulk to a mailing list')
  } else if ((header('auto-submitted') ?? 'no').toLowerCase() !== 'no') {
    notes.push('sent automatically')
  }

  const tab = GMAIL_TABS.find(([label]) => message.labelIds.includes(label))
  if (tab) notes.push(`Gmail filed it under ${tab[1]}`)
  if (message.labelIds.includes('STARRED')) notes.push('starred by the owner')

  const files = message.attachments.map((a) => a.filename).filter(Boolean)
  if (files.length > 0) {
    const shown = files.slice(0, 3).map((name) => clip(name, 60))
    const more = files.length > shown.length ? ` and ${files.length - shown.length} more` : ''
    notes.push(`attached: ${shown.join(', ')}${more}`)
  }
  return notes
}

const GMAIL_TABS: readonly (readonly [string, string])[] = [
  ['CATEGORY_PROMOTIONS', 'Promotions'],
  ['CATEGORY_SOCIAL', 'Social'],
  ['CATEGORY_UPDATES', 'Updates'],
  ['CATEGORY_FORUMS', 'Forums'],
  ['CATEGORY_PERSONAL', 'Primary']
]

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const isoDate = (date: Date): string => {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function describeDate(epochMs: number): string {
  const date = new Date(epochMs)
  return `${WEEKDAYS[date.getDay()]}, ${isoDate(date)}`
}

/**
 * The week after the message was sent, day by day. A small model gets "by
 * Thursday" wrong by a day when it has to count; looking it up it gets right.
 */
function comingDays(epochMs: number): string {
  const days: string[] = []
  for (let offset = 1; offset <= 7; offset++) {
    const date = new Date(epochMs)
    date.setDate(date.getDate() + offset)
    const name = offset === 1 ? 'tomorrow' : WEEKDAYS[date.getDay()]
    days.push(`${name} ${isoDate(date)}`)
  }
  return days.join(', ')
}

function clip(value: string, max = MAX_HEADER_CHARS): string {
  const flat = value.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

function isMostlyHebrew(text: string): boolean {
  const hebrew = text.match(/[֐-׿]/g)?.length ?? 0
  const latin = text.match(/[A-Za-z]/g)?.length ?? 0
  return hebrew > latin
}

// ---- message text

/** The readable text of a message: plain text if it has any, otherwise its HTML flattened. */
export function messageText(message: MessageForAnalysis): string {
  const plain = cleanText(message.bodyText ?? '')
  const text = plain || cleanText(htmlToText(message.bodyHtml ?? ''))
  return text.slice(0, MAX_BODY_CHARS)
}

/** Strips what costs the model time and tells it nothing: links, padding, quoted replies. */
export function cleanText(raw: string): string {
  let text = raw
    .replace(/\r\n?/g, '\n')
    // Invisible characters that marketing mail pads its preview text with.
    .replace(/[­͏؜᠎​-‏‪-‮⁠-⁤﻿]/g, '')
    .replace(/ /g, ' ')
    .replace(/<?https?:\/\/[^\s<>"')\]]+>?/g, '[link]')

  text = dropQuotedReply(text)

  const lines = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    // Reply quotes, and rules drawn with punctuation.
    .filter((line) => !line.startsWith('>') && !/^[-=_*~#.|\s]{3,}$/.test(line))

  return lines
    .join('\n')
    .replace(/(\[link\][ \n]*){2,}/g, '[link]\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Where the text of an earlier message begins, in the forms common mail programs use. */
const QUOTE_MARKERS: readonly RegExp[] = [
  /^On\b[^\n]{0,200}(?:\n[^\n]{0,120})?\bwrote:[ \t]*$/m,
  /^בתאריך[^\n]{0,200}(?:\n[^\n]{0,120})?מאת[^\n]{0,200}:[ \t]*$/m,
  /^-{2,} ?(?:Original Message|הודעה מקורית) ?-{2,}[ \t]*$/im,
  /^From:[^\n]+\n(?:Sent|Date):[^\n]+\n(?:To|Subject):/m,
  /^מאת:[^\n]+\n(?:נשלח|תאריך):[^\n]+\n(?:אל|נושא):/m
]

function dropQuotedReply(text: string): string {
  let cut = text.length
  for (const marker of QUOTE_MARKERS) {
    const at = text.search(marker)
    if (at >= 0 && at < cut) cut = at
  }
  // A message that is nothing but the quoted part (a bare forward) is kept whole.
  return text.slice(0, cut).trim().length >= 20 ? text.slice(0, cut) : text
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
  zwnj: '',
  zwj: '',
  shy: ''
}

/** A rough flattening of HTML mail, enough for a model to read; not a renderer. */
export function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|style|script|title|svg)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, code: string) => codePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => codePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (whole: string, name: string) => ENTITIES[name.toLowerCase()] ?? whole)
}

function codePoint(code: number): string {
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
}
