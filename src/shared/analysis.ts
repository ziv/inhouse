// What the local model is asked about every message, shared by the main
// process (which asks) and the window (which shows the answers).

export const MAIL_CATEGORIES = [
  'personal',
  'work',
  'transaction',
  'bill',
  'account',
  'newsletter',
  'promotion',
  'social',
  'other'
] as const
export type MailCategory = (typeof MAIL_CATEGORIES)[number]

export const MAIL_ACTIONS = ['none', 'reply', 'do', 'read'] as const
export type MailAction = (typeof MAIL_ACTIONS)[number]

export const MAIL_IMPORTANCE = ['low', 'normal', 'high'] as const
export type MailImportance = (typeof MAIL_IMPORTANCE)[number]

/** The model's answer about one message. */
export interface MailAnalysis {
  /** One sentence, in the language of the message. */
  summary: string
  category: MailCategory
  action: MailAction
  /** YYYY-MM-DD, only when the message states a date to act by. */
  deadline: string | null
  importance: MailImportance
  /** Money the message is about, with `currency` as a three-letter code. */
  amount: number | null
  currency: string | null
}

/** Where the analysis of downloaded mail stands, across all mailboxes. */
export interface AnalysisStatus {
  running: boolean
  paused: boolean
  /** Why analysis stopped, when it stopped by itself. */
  error: string | null
  /** Messages downloaded so far. */
  total: number
  /** Messages dealt with: answered by the model, or needing no answer (mail you sent). */
  analyzed: number
  /** Messages the model could not give a usable answer for. */
  failed: number
  /** How many messages landed in each category. */
  categories: { category: MailCategory; count: number }[]
  /** Average seconds a message takes in the current run; null until one is done. */
  secondsPerMessage: number | null
}

/** One analyzed message, for showing recent results. */
export interface AnalyzedMessage extends MailAnalysis {
  accountId: string
  id: string
  /** Epoch ms. */
  receivedAt: number | null
  from: string | null
  subject: string | null
}
