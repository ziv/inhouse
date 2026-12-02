import type { MailAction, MailAnalysis, MailCategory, MailImportance } from './analysis'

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

/** Every part narrows the result; an empty filter matches all downloaded mail. */
export interface MailFilter {
  /** Words that must all appear in the subject, sender, recipients, preview or summary. */
  text?: string
  /** Part of the sender's name or address. */
  from?: string
  label?: MailLabel
  categories?: MailCategory[]
  actions?: MailAction[]
  importance?: MailImportance[]
  /** First day to include, YYYY-MM-DD. */
  after?: string
  /** Last day to include, YYYY-MM-DD. */
  before?: string
  hasDeadline?: boolean
  hasAmount?: boolean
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
  /** Null until the model has been through the message. */
  analysis: MailAnalysis | null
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
