import {
  MAIL_ACTIONS,
  MAIL_CATEGORIES,
  MAIL_IMPORTANCE,
  type MailAnalysis
} from '../../shared/analysis'

// The shape the model must answer in, and how that answer is read back.
//
// The answer is plain "name: value" lines rather than JSON. Hebrew
// abbreviations such as ש"ח and בע"מ contain a double quote, which ends a JSON
// string early and corrupts everything after it; a line of free text has no
// such trap. Lines also cost fewer tokens, and tokens are what takes time.

/** Longest summary the model may write, in characters. */
const MAX_SUMMARY_CHARS = 220

const oneOf = (values: readonly string[]): string => values.map((v) => `"${v}"`).join(' | ')

/**
 * Grammar (GBNF) that the model's output is constrained to, so every answer
 * has all the fields with values from the closed lists. The summary comes
 * first on purpose: writing it makes the model read the message before it
 * commits to a category.
 */
export const ANSWER_GRAMMAR = String.raw`
root ::= "summary: " text "\ncategory: " category "\naction: " action "\ndeadline: " deadline "\namount: " amount "\nimportance: " importance
text ::= [^\n\r]{1,${MAX_SUMMARY_CHARS}}
category ::= ${oneOf(MAIL_CATEGORIES)}
action ::= ${oneOf(MAIL_ACTIONS)}
deadline ::= "none" | [0-9]{4} "-" [0-9]{2} "-" [0-9]{2}
amount ::= "none" | [0-9]{1,9} ("." [0-9]{1,2})? " " [A-Z]{3}
importance ::= ${oneOf(MAIL_IMPORTANCE)}
`.trim()

/** Enough for the longest answer the grammar allows, in a script that takes many tokens. */
export const MAX_ANSWER_TOKENS = 320

/** How far past the message's own date a deadline can plausibly be. */
const MAX_DEADLINE_AHEAD_MS = 3 * 365 * 24 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Reads the model's answer. Returns null when it is unusable, which with the
 * grammar in force only happens if the answer was cut short.
 *
 * `sentAt` (epoch ms) is used to drop deadlines the model invented: a date
 * before the message was sent, or years after it.
 */
export function parseAnswer(text: string, sentAt: number | null): MailAnalysis | null {
  const fields = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const split = line.indexOf(': ')
    if (split <= 0) continue
    const name = line.slice(0, split).trim()
    // The summary is free text and may itself contain "category: ..."; first one wins.
    if (!fields.has(name)) fields.set(name, line.slice(split + 2).trim())
  }

  const summary = fields.get('summary')
  const category = fields.get('category')
  const action = fields.get('action')
  const importance = fields.get('importance')
  if (!summary) return null
  if (!isOneOf(MAIL_CATEGORIES, category)) return null
  if (!isOneOf(MAIL_ACTIONS, action)) return null
  if (!isOneOf(MAIL_IMPORTANCE, importance)) return null

  const money = parseAmount(fields.get('amount'))
  return {
    summary,
    category,
    action,
    deadline: parseDeadline(fields.get('deadline'), sentAt),
    importance,
    amount: money?.amount ?? null,
    currency: money?.currency ?? null
  }
}

function isOneOf<T extends string>(values: readonly T[], value: string | undefined): value is T {
  return value !== undefined && (values as readonly string[]).includes(value)
}

function parseDeadline(value: string | undefined, sentAt: number | null): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '')
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  // Rejects dates that do not exist, such as the 31st of February.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null
  }
  if (sentAt !== null) {
    const time = date.getTime()
    if (time < sentAt - DAY_MS || time > sentAt + MAX_DEADLINE_AHEAD_MS) return null
  }
  return match[0]
}

/** Codes models write that are not the official one. */
const CURRENCY_ALIASES: Record<string, string> = { NIS: 'ILS', SHK: 'ILS', US$: 'USD' }

function parseAmount(value: string | undefined): { amount: number; currency: string } | null {
  const match = /^(\d+(?:\.\d+)?) ([A-Z]{3})$/.exec(value ?? '')
  if (!match) return null
  const amount = Number(match[1])
  if (!Number.isFinite(amount) || amount <= 0) return null
  const code = match[2]!
  return { amount, currency: CURRENCY_ALIASES[code] ?? code }
}
