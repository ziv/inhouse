import type {
  FieldFilter,
  MailAttachment,
  MailCursor,
  MailDetail,
  MailFilter,
  MailLabel,
  MailListItem,
  MailPage
} from '../../shared/mail'
import type { Answers, Definition } from '../../shared/schema'
import { AnalysisStore, messageKey } from '../analysis/store'
import type { Database } from '../db/database'

// Read-only queries over the downloaded mail, for the mail screen and for the
// conversation with the model. Nothing here changes a message.

type Param = string | number

/** The Gmail label id behind each filterable mark. */
const GMAIL_LABEL_IDS: Record<MailLabel, string> = {
  inbox: 'INBOX',
  sent: 'SENT',
  unread: 'UNREAD',
  starred: 'STARRED',
  important: 'IMPORTANT',
  primary: 'CATEGORY_PERSONAL',
  promotions: 'CATEGORY_PROMOTIONS',
  social: 'CATEGORY_SOCIAL',
  updates: 'CATEGORY_UPDATES',
  forums: 'CATEGORY_FORUMS'
}

/** Words of a text search beyond this many are ignored. */
const MAX_SEARCH_WORDS = 6

// Messages, with whether the model has answered about each. Only the columns
// stored ahead of the message body are selected for lists, so SQLite does not
// have to read the bodies to produce them. The answers themselves are one row
// each in analysis_values and are fetched for the page once it is known.
const FROM = `
  FROM messages m
  LEFT JOIN analysis_runs r
    ON r.account_id = m.account_id AND r.message_id = m.id AND r.status = 'done'`

const LIST_COLUMNS = `
  m.rowid AS row, m.account_id, m.id, m.internal_date, m.from_header, m.subject, m.snippet,
  m.label_ids, (m.attachments IS NOT NULL AND m.attachments <> '[]') AS has_attachment,
  (r.status IS NOT NULL) AS answered`

/** An answer of this message to one question; `?` is the field id. */
const VALUE_OF = `SELECT 1 FROM analysis_values v
  WHERE v.account_id = m.account_id AND v.message_id = m.id AND v.field_id = ?`

interface ListRow {
  row: number
  account_id: string
  id: string
  internal_date: number | null
  from_header: string | null
  subject: string | null
  snippet: string | null
  label_ids: string | null
  has_attachment: number
  answered: number
}

/** How often each answer to one question occurs among the matching mail. */
export interface FieldCounts {
  fieldId: string
  /** By option id, or "yes" and "no". Most common first. */
  values: { value: string; count: number }[]
}

/** The amounts found for one question among the matching mail, added up per currency. */
export interface FieldSums {
  fieldId: string
  sums: { currency: string; sum: number; count: number }[]
}

export interface MailTotals {
  /** Messages matching the filter. */
  matching: number
  counts: FieldCounts[]
  sums: FieldSums[]
}

export class MailBrowser {
  private readonly db: Database
  private readonly answers: AnalysisStore

  constructor(db: Database) {
    this.db = db
    this.answers = new AnalysisStore(db)
  }

  /** A page of matching messages, newest first. */
  list(
    filter: MailFilter,
    cursor: MailCursor | null,
    limit: number,
    definition: Definition
  ): MailPage {
    const { conditions, params } = where(filter)
    if (cursor) {
      conditions.push('(m.internal_date < ? OR (m.internal_date = ? AND m.rowid < ?))')
      params.push(cursor.receivedAt, cursor.receivedAt, cursor.row)
    }
    // One more than asked for, to learn whether another page exists.
    const rows = this.db
      .prepare(
        `SELECT ${LIST_COLUMNS} ${FROM}
         WHERE ${conditions.join(' AND ')}
         ORDER BY m.internal_date DESC, m.rowid DESC
         LIMIT ?`
      )
      .all(...params, limit + 1) as unknown as ListRow[]

    const page = rows.slice(0, limit)
    const last = page.at(-1)
    const more = rows.length > limit && last !== undefined && last.internal_date !== null
    const answers = this.answersOf(page, definition)
    return {
      items: page.map((row) => toListItem(row, answers)),
      next: more ? { receivedAt: last.internal_date!, row: last.row } : null
    }
  }

  count(filter: MailFilter): number {
    const { conditions, params } = where(filter)
    const row = this.db
      .prepare(`SELECT COUNT(*) AS n FROM messages m WHERE ${conditions.join(' AND ')}`)
      .get(...params) as { n: number }
    return row.n
  }

  /**
   * Counts and sums over everything the filter matches, however many messages
   * that is, for the questions the definition gives to the conversation.
   */
  totals(filter: MailFilter, definition: Definition): MailTotals {
    const { conditions, params } = where(filter)
    const matching = `FROM messages m
      JOIN analysis_values v
        ON v.account_id = m.account_id AND v.message_id = m.id AND v.field_id = ?
      WHERE ${conditions.join(' AND ')}`

    const totals: MailTotals = { matching: this.count(filter), counts: [], sums: [] }
    for (const id of definition.display.chat) {
      const field = definition.fields.find((candidate) => candidate.id === id && candidate.enabled)
      if (field?.type === 'choice') {
        const values = this.db
          .prepare(
            `SELECT v.option_id AS value, COUNT(*) AS count ${matching} AND v.option_id IS NOT NULL
             GROUP BY v.option_id ORDER BY count DESC`
          )
          .all(id, ...params) as unknown as FieldCounts['values']
        if (values.length > 0) totals.counts.push({ fieldId: id, values })
      } else if (field?.type === 'yesno') {
        const values = this.db
          .prepare(
            `SELECT CASE v.number_value WHEN 1 THEN 'yes' ELSE 'no' END AS value, COUNT(*) AS count
             ${matching} AND v.number_value IS NOT NULL
             GROUP BY value ORDER BY count DESC`
          )
          .all(id, ...params) as unknown as FieldCounts['values']
        if (values.length > 0) totals.counts.push({ fieldId: id, values })
      } else if (field?.type === 'money') {
        const sums = this.db
          .prepare(
            `SELECT v.unit AS currency, SUM(v.number_value) AS sum, COUNT(*) AS count
             ${matching} AND v.number_value IS NOT NULL AND v.unit IS NOT NULL
             GROUP BY v.unit ORDER BY count DESC`
          )
          .all(id, ...params) as unknown as FieldSums['sums']
        if (sums.length > 0) totals.sums.push({ fieldId: id, sums })
      }
    }
    return totals
  }

  /** One whole message, or null if it is not (or no longer) stored. */
  get(accountId: string, id: string, definition: Definition): MailDetail | null {
    const row = this.db
      .prepare(
        `SELECT ${LIST_COLUMNS}, m.to_header, m.cc_header, m.body_text, m.body_html, m.attachments
         ${FROM}
         WHERE m.account_id = ? AND m.id = ? AND m.fetched_at IS NOT NULL`
      )
      .get(accountId, id) as
      | (ListRow & {
          to_header: string | null
          cc_header: string | null
          body_text: string | null
          body_html: string | null
          attachments: string | null
        })
      | undefined
    if (!row) return null
    return {
      ...toListItem(row, this.answersOf([row], definition)),
      to: row.to_header,
      cc: row.cc_header,
      bodyText: row.body_text,
      bodyHtml: row.body_html,
      attachments: parseAttachments(row.attachments)
    }
  }

  private answersOf(rows: readonly ListRow[], definition: Definition): Map<string, Answers> {
    return this.answers.answersFor(
      rows.filter((row) => row.answered === 1).map((row) => ({ accountId: row.account_id, id: row.id })),
      definition
    )
  }
}

function where(filter: MailFilter): { conditions: string[]; params: Param[] } {
  const conditions = ['m.fetched_at IS NOT NULL']
  const params: Param[] = []

  for (const word of words(filter.text)) {
    // The model's free-text answers are searched along with the message itself.
    conditions.push(
      `(m.subject LIKE ? ESCAPE '\\' OR m.from_header LIKE ? ESCAPE '\\'
        OR m.to_header LIKE ? ESCAPE '\\' OR m.snippet LIKE ? ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM analysis_values v
                   WHERE v.account_id = m.account_id AND v.message_id = m.id
                     AND v.text_value LIKE ? ESCAPE '\\'))`
    )
    const pattern = contains(word)
    params.push(pattern, pattern, pattern, pattern, pattern)
  }
  for (const word of words(filter.from)) {
    conditions.push(`m.from_header LIKE ? ESCAPE '\\'`)
    params.push(contains(word))
  }
  if (filter.label) {
    // Stored as a JSON array of ids, so the quotes keep INBOX from matching a longer id.
    conditions.push('instr(m.label_ids, ?) > 0')
    params.push(`"${GMAIL_LABEL_IDS[filter.label]}"`)
  }

  for (const [fieldId, condition] of Object.entries(filter.fields ?? {})) {
    answerConditions(fieldId, condition, conditions, params)
  }

  const after = dayStart(filter.after)
  if (after !== null) {
    conditions.push('m.internal_date >= ?')
    params.push(after)
  }
  const before = dayStart(filter.before)
  if (before !== null) {
    // The chosen day is included, so the limit is the start of the day after it.
    const next = new Date(before)
    next.setDate(next.getDate() + 1)
    conditions.push('m.internal_date < ?')
    params.push(next.getTime())
  }

  if (filter.hasAttachment) conditions.push(`m.attachments IS NOT NULL AND m.attachments <> '[]'`)
  return { conditions, params }
}

/**
 * Conditions on the answer to one question. Which parts of the condition are
 * set says which kind of answer is meant; whoever builds the filter sets only
 * the parts that fit the question.
 */
function answerConditions(
  fieldId: string,
  condition: FieldFilter,
  conditions: string[],
  params: Param[]
): void {
  const narrow: string[] = []
  const values: Param[] = []
  if (condition.anyOf && condition.anyOf.length > 0) {
    narrow.push(`v.option_id IN (${condition.anyOf.map(() => '?').join(', ')})`)
    values.push(...condition.anyOf)
  }
  if (condition.from) {
    narrow.push('v.date_value >= ?')
    values.push(condition.from)
  }
  if (condition.to) {
    narrow.push('v.date_value <= ?')
    values.push(condition.to)
  }
  if (condition.min !== undefined) {
    narrow.push('v.number_value >= ?')
    values.push(condition.min)
  }
  if (condition.max !== undefined) {
    narrow.push('v.number_value <= ?')
    values.push(condition.max)
  }
  if (condition.is !== undefined) {
    narrow.push('v.number_value = ?')
    values.push(condition.is ? 1 : 0)
  }

  if (narrow.length > 0) {
    conditions.push(`EXISTS (${VALUE_OF} AND ${narrow.join(' AND ')})`)
    params.push(fieldId, ...values)
  } else if (condition.has === true) {
    conditions.push(`EXISTS (${VALUE_OF})`)
    params.push(fieldId)
  }
  if (condition.has === false) {
    conditions.push(`NOT EXISTS (${VALUE_OF})`)
    params.push(fieldId)
  }
}

function words(text: string | undefined): string[] {
  return (text ?? '').split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_WORDS)
}

/** A LIKE pattern matching the word anywhere, with LIKE's own wildcards taken literally. */
function contains(word: string): string {
  return `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}

/** Midnight at the start of a YYYY-MM-DD day, in local time, as epoch ms. */
function dayStart(day: string | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '')
  if (!match) return null
  const time = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime()
  return Number.isNaN(time) ? null : time
}

function toListItem(row: ListRow, answers: Map<string, Answers>): MailListItem {
  const labels = row.label_ids ?? ''
  const has = (id: string): boolean => labels.includes(`"${id}"`)
  return {
    accountId: row.account_id,
    id: row.id,
    receivedAt: row.internal_date,
    from: row.from_header,
    subject: row.subject,
    snippet: row.snippet ?? '',
    unread: has('UNREAD'),
    starred: has('STARRED'),
    sent: has('SENT'),
    hasAttachment: row.has_attachment === 1,
    // A message the model answered about may still have no answers to show:
    // every question it was asked may allow "none".
    answers: row.answered === 1 ? (answers.get(messageKey(row.account_id, row.id)) ?? {}) : null
  }
}

function parseAttachments(json: string | null): MailAttachment[] {
  try {
    const list = JSON.parse(json ?? '[]') as Partial<MailAttachment>[]
    return list.map((item) => ({
      filename: item.filename || 'unnamed',
      mimeType: item.mimeType ?? '',
      size: item.size ?? 0
    }))
  } catch {
    return []
  }
}
