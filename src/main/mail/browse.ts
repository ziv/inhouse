import type {
  MailAction,
  MailAnalysis,
  MailCategory,
  MailImportance
} from '../../shared/analysis'
import type {
  MailAttachment,
  MailCursor,
  MailDetail,
  MailFilter,
  MailLabel,
  MailListItem,
  MailPage
} from '../../shared/mail'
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

// Messages with the model's answer next to them, when there is one. Only the
// columns stored ahead of the message body are selected for lists, so SQLite
// does not have to read the bodies to produce them.
const FROM = `
  FROM messages m
  LEFT JOIN analysis a
    ON a.account_id = m.account_id AND a.message_id = m.id AND a.status = 'done'`

const LIST_COLUMNS = `
  m.rowid AS row, m.account_id, m.id, m.internal_date, m.from_header, m.subject, m.snippet,
  m.label_ids, (m.attachments IS NOT NULL AND m.attachments <> '[]') AS has_attachment,
  a.summary, a.category, a.action, a.deadline, a.importance, a.amount, a.currency`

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
  summary: string | null
  category: MailCategory | null
  action: MailAction | null
  deadline: string | null
  importance: MailImportance | null
  amount: number | null
  currency: string | null
}

export interface MailTotals {
  /** Messages matching the filter. */
  matching: number
  categories: { category: MailCategory; count: number }[]
  /** Sums of the amounts the model found, one per currency. */
  amounts: { currency: string; sum: number; count: number }[]
}

export class MailBrowser {
  private readonly db: Database

  constructor(db: Database) {
    this.db = db
  }

  /** A page of matching messages, newest first. */
  list(filter: MailFilter, cursor: MailCursor | null, limit: number): MailPage {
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
    return {
      items: page.map(toListItem),
      next: more ? { receivedAt: last.internal_date!, row: last.row } : null
    }
  }

  count(filter: MailFilter): number {
    const { conditions, params } = where(filter)
    const row = this.db
      .prepare(`SELECT COUNT(*) AS n ${FROM} WHERE ${conditions.join(' AND ')}`)
      .get(...params) as { n: number }
    return row.n
  }

  /** Counts and sums over everything the filter matches, however many messages that is. */
  totals(filter: MailFilter): MailTotals {
    const { conditions, params } = where(filter)
    const condition = conditions.join(' AND ')
    const categories = this.db
      .prepare(
        `SELECT a.category AS category, COUNT(*) AS count ${FROM}
         WHERE ${condition} AND a.category IS NOT NULL
         GROUP BY a.category ORDER BY count DESC`
      )
      .all(...params) as unknown as MailTotals['categories']
    const amounts = this.db
      .prepare(
        `SELECT a.currency AS currency, SUM(a.amount) AS sum, COUNT(*) AS count ${FROM}
         WHERE ${condition} AND a.amount IS NOT NULL AND a.currency IS NOT NULL
         GROUP BY a.currency ORDER BY count DESC`
      )
      .all(...params) as unknown as MailTotals['amounts']
    return { matching: this.count(filter), categories, amounts }
  }

  /** One whole message, or null if it is not (or no longer) stored. */
  get(accountId: string, id: string): MailDetail | null {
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
      ...toListItem(row),
      to: row.to_header,
      cc: row.cc_header,
      bodyText: row.body_text,
      bodyHtml: row.body_html,
      attachments: parseAttachments(row.attachments)
    }
  }
}

function where(filter: MailFilter): { conditions: string[]; params: Param[] } {
  const conditions = ['m.fetched_at IS NOT NULL']
  const params: Param[] = []

  for (const word of words(filter.text)) {
    conditions.push(
      `(m.subject LIKE ? ESCAPE '\\' OR m.from_header LIKE ? ESCAPE '\\'
        OR m.to_header LIKE ? ESCAPE '\\' OR m.snippet LIKE ? ESCAPE '\\'
        OR a.summary LIKE ? ESCAPE '\\')`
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

  const among = (column: string, values: readonly string[] | undefined): void => {
    if (!values || values.length === 0) return
    conditions.push(`${column} IN (${values.map(() => '?').join(', ')})`)
    params.push(...values)
  }
  among('a.category', filter.categories)
  among('a.action', filter.actions)
  among('a.importance', filter.importance)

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

  if (filter.hasDeadline) conditions.push('a.deadline IS NOT NULL')
  if (filter.hasAmount) conditions.push('a.amount IS NOT NULL')
  if (filter.hasAttachment) conditions.push(`m.attachments IS NOT NULL AND m.attachments <> '[]'`)
  return { conditions, params }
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

function toListItem(row: ListRow): MailListItem {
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
    analysis: toAnalysis(row)
  }
}

function toAnalysis(row: ListRow): MailAnalysis | null {
  if (!row.summary || !row.category || !row.action || !row.importance) return null
  return {
    summary: row.summary,
    category: row.category,
    action: row.action,
    deadline: row.deadline,
    importance: row.importance,
    amount: row.amount,
    currency: row.currency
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
