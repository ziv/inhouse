import type { Answers, Definition, DefinitionError } from './schema'

// The state of the analysis as the window sees it. What is asked is in
// schema.ts; this is about how far the asking has got.

/** How often each value of a counted question was given. */
export type Tallies = Record<string, { optionId: string; count: number }[]>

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
  /** Counts for the questions the definition asks to be counted, by field id. */
  tallies: Tallies
  /** Average seconds a message takes in the current run; null until one is done. */
  secondsPerMessage: number | null
  /** Something the person should know once, such as answers deleted by an update. */
  notice: string | null
}

/** One analyzed message, for showing recent results. */
export interface AnalyzedMessage {
  accountId: string
  id: string
  /** Epoch ms. */
  receivedAt: number | null
  from: string | null
  subject: string | null
  answers: Answers
}

// ---- changing the definition

export type SaveDefinitionResult =
  | { ok: true; definition: Definition; deletedAnswers: boolean }
  | { ok: false; reason: 'invalid'; errors: DefinitionError[] }
  /** Saving deletes answers and the call did not say that this is understood. */
  | { ok: false; reason: 'needs_confirmation' }
  | { ok: false; reason: 'failed'; message: string }

/** `message` is null when the person closed the dialog without choosing a file. */
export type ExportResult = { ok: true; path: string } | { ok: false; message: string | null }

export type ImportResult =
  | { ok: true; definition: Definition }
  | { ok: false; message: string | null; errors: DefinitionError[] }

/** Trying a definition on a few messages without saving it. */
export type TryEvent =
  | {
      id: number
      type: 'result'
      message: { accountId: string; id: string; from: string | null; subject: string | null }
      /** Null when the model's answer could not be read. */
      answers: Answers | null
      /** The answers stored for the message now, if any. */
      stored: Answers | null
      seconds: number
    }
  | { id: number; type: 'done' }
  | { id: number; type: 'error'; message: string }

/** How the conversation about the mail is set up. Has no effect on stored answers. */
export interface ChatSettings {
  /** What the chat model is told about its job. */
  instructions: string
  /** Tokens of message lines it reads for a question. */
  rowsTokens: number
  /** Tokens of the open message it reads. */
  openTokens: number
  /** The longest answer, in tokens. */
  answerTokens: number
}

export const CHAT_LIMITS = {
  instructionsChars: 2000,
  rowsTokens: [500, 4000],
  openTokens: [200, 1500],
  answerTokens: [100, 1200]
} as const

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  instructions: `You answer questions about the email of a mailbox owner.

Rules:
- Answer only from the lines you are given and from the open message, if one is shown. If they do not contain the answer, say so plainly.
- For "how many" and "how much", use the totals you are given. Do not add numbers up yourself.
- When you point to a message, name its sender and date.
- Be brief. Answer in the language of the question.
- Write plain text. No Markdown: no asterisks, no headings.`,
  rowsTokens: 3000,
  openTokens: 1200,
  answerTokens: 700
}

/** A tidy copy of chat settings from anywhere, with out-of-range values pulled back in. */
export function readChatSettings(raw: unknown): ChatSettings {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const within = (value: unknown, [low, high]: readonly [number, number], fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(high, Math.max(low, Math.round(value)))
      : fallback
  const instructions =
    typeof input.instructions === 'string' && input.instructions.trim()
      ? input.instructions.trim().slice(0, CHAT_LIMITS.instructionsChars)
      : DEFAULT_CHAT_SETTINGS.instructions
  return {
    instructions,
    rowsTokens: within(input.rowsTokens, CHAT_LIMITS.rowsTokens, DEFAULT_CHAT_SETTINGS.rowsTokens),
    openTokens: within(input.openTokens, CHAT_LIMITS.openTokens, DEFAULT_CHAT_SETTINGS.openTokens),
    answerTokens: within(input.answerTokens, CHAT_LIMITS.answerTokens, DEFAULT_CHAT_SETTINGS.answerTokens)
  }
}
