import type { Answers } from './schema'

// Browsing the downloaded mail: what can be asked for and what comes back.

/** Gmail's own marks on a message that can be filtered by. */
export const MAIL_LABELS = [
  'inbox',
  'sent',
  'unread',
  'starred',
  'important',
  'primary',
  'promotions',
  'social',
  'updates',
  'forums'
] as const
export type MailLabel = (typeof MAIL_LABELS)[number]

/**
 * A condition on the model's answer to one question. Which parts apply depends
 * on the kind of answer the question takes; the others are ignored.
 */
export interface FieldFilter {
  /** A choice: the answer is one of these option ids. */
  anyOf?: string[]
  /** A date, an amount or a number: the message has (true) or lacks (false) one. */
  has?: boolean
  /** A date: on or after this day, YYYY-MM-DD. */
  from?: string
  /** A date: on or before this day, YYYY-MM-DD. */
  to?: string
  /** An amount or a number: at least this. */
  min?: number
  /** An amount or a number: at most this. */
  max?: number
  /** Yes or no. */
  is?: boolean
}

/** Every part narrows the result; an empty filter matches all downloaded mail. */
export interface MailFilter {
  /** Words that must all appear in the subject, sender, recipients, preview or a free-text answer. */
  text?: string
  /** Part of the sender's name or address. */
  from?: string
  label?: MailLabel
  /** Conditions on the model's answers, by field id. */
  fields?: Record<string, FieldFilter>
  /** First day to include, YYYY-MM-DD. */
  after?: string
  /** Last day to include, YYYY-MM-DD. */
  before?: string
  hasAttachment?: boolean
}

export interface MailListItem {
  accountId: string
  id: string
  /** Epoch ms. */
  receivedAt: number | null
  from: string | null
  subject: string | null
  /** Gmail's short preview of the text. */
  snippet: string
  unread: boolean
  starred: boolean
  sent: boolean
  hasAttachment: boolean
  /** The model's answers by field id. Null until the model has been through the message. */
  answers: Answers | null
}

/** Where a page of results ended, to ask for the next one. */
export interface MailCursor {
  receivedAt: number
  row: number
}

export interface MailPage {
  items: MailListItem[]
  /** Null when there is nothing after this page. */
  next: MailCursor | null
}

export interface MailAttachment {
  filename: string
  mimeType: string
  size: number
}

/** A whole message, for reading. */
export interface MailDetail extends MailListItem {
  to: string | null
  cc: string | null
  bodyText: string | null
  bodyHtml: string | null
  attachments: MailAttachment[]
}

/** One turn of the conversation about the mail. */
export interface ChatTurn {
  role: 'user' | 'assistant'
  text: string
}

export interface ChatRequest {
  question: string
  /** The mail the question is about: whatever this filter shows. */
  filter: MailFilter
  /** The message open for reading, if any; its full text is given to the model. */
  open: { accountId: string; id: string } | null
  /** Earlier turns of this conversation, oldest first. */
  history: ChatTurn[]
}

/** Progress of one answer, sent as it is written. */
export type ChatEvent =
  | { id: number; type: 'scope'; matching: number; included: number }
  | { id: number; type: 'text'; text: string }
  | { id: number; type: 'done' }
  | { id: number; type: 'error'; message: string }
