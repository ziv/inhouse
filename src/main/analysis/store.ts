import {
  MAIL_CATEGORIES,
  type AnalyzedMessage,
  type MailAnalysis,
  type MailCategory
} from '../../shared/analysis'
import type { Database } from '../db/database'
import type { MessageForAnalysis } from './prompt'

export interface AnalysisTally {
  /** Messages downloaded so far, across mailboxes. */
  total: number
  /** Messages dealt with at the current prompt version, whatever the outcome. */
  analyzed: number
  failed: number
  categories: { category: MailCategory; count: number }[]
}

interface MessageRow {
  account_id: string
  id: string
  internal_date: number | null
  label_ids: string | null
  subject: string | null
  from_header: string | null
  to_header: string | null
  cc_header: string | null
  headers: string | null
  body_text: string | null
  body_html: string | null
  attachments: string | null
}

const PAUSED_KEY = 'analysis_paused'

/** All reads and writes of what the model said about the mail. */
export class AnalysisStore {
  private readonly db: Database

  constructor(db: Database) {
    this.db = db
  }

  /**
   * Downloaded messages with no answer at this prompt version, newest first.
   * Only ids, so that message bodies are read one at a time as they are needed.
   */
  pendingIds(promptVersion: number, limit: number): { accountId: string; id: string }[] {
    const rows = this.db
      .prepare(
        `SELECT m.account_id, m.id FROM messages m
         WHERE m.fetched_at IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM analysis a
             WHERE a.account_id = m.account_id AND a.message_id = m.id AND a.prompt_version = ?
           )
         ORDER BY m.internal_date DESC
         LIMIT ?`
      )
      .all(promptVersion, limit) as { account_id: string; id: string }[]
    return rows.map((row) => ({ accountId: row.account_id, id: row.id }))
  }

  /** Null when the message is gone, which happens if its mailbox was disconnected meanwhile. */
  loadMessage(accountId: string, id: string): MessageForAnalysis | null {
    const row = this.db
      .prepare(
        `SELECT account_id, id, internal_date, label_ids, subject, from_header, to_header,
                cc_header, headers, body_text, body_html, attachments
         FROM messages WHERE account_id = ? AND id = ? AND fetched_at IS NOT NULL`
      )
      .get(accountId, id) as MessageRow | undefined
    if (!row) return null
    return {
      accountId: row.account_id,
      id: row.id,
      internalDate: row.internal_date,
      labelIds: parseJson<string[]>(row.label_ids, []),
      subject: row.subject,
      from: row.from_header,
      to: row.to_header,
      cc: row.cc_header,
      headers: parseJson<{ name: string; value: string }[]>(row.headers, []),
      bodyText: row.body_text,
      bodyHtml: row.body_html,
      attachments: parseJson<{ filename: string }[]>(row.attachments, [])
    }
  }

  saveDone(
    accountId: string,
    id: string,
    run: { promptVersion: number; modelId: string; now: number; durationMs: number },
    answer: MailAnalysis
  ): void {
    this.write(accountId, id, run.promptVersion, run.now, {
      status: 'done',
      modelId: run.modelId,
      durationMs: run.durationMs,
      answer
    })
  }

  /** For a message that needs no answer, such as one the owner sent. */
  saveSkipped(accountId: string, id: string, promptVersion: number, now: number, note: string): void {
    this.write(accountId, id, promptVersion, now, { status: 'skipped', note })
  }

  /** For a message the model gave no usable answer for. It is not tried again at this version. */
  saveFailed(
    accountId: string,
    id: string,
    run: { promptVersion: number; modelId: string; now: number },
    note: string
  ): void {
    this.write(accountId, id, run.promptVersion, run.now, {
      status: 'failed',
      modelId: run.modelId,
      note
    })
  }

  private write(
    accountId: string,
    id: string,
    promptVersion: number,
    now: number,
    row: {
      status: 'done' | 'skipped' | 'failed'
      modelId?: string
      durationMs?: number
      note?: string
      answer?: MailAnalysis
    }
  ): void {
    const answer = row.answer
    // Written only while the message still exists: its mailbox may have been
    // disconnected while the model was busy with it.
    this.db
      .prepare(
        `INSERT OR REPLACE INTO analysis (
           account_id, message_id, prompt_version, model_id, analyzed_at, duration_ms, status,
           note, summary, category, action, deadline, importance, amount, currency
         )
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM messages WHERE account_id = ? AND id = ?)`
      )
      .run(
        accountId,
        id,
        promptVersion,
        row.modelId ?? null,
        now,
        row.durationMs ?? null,
        row.status,
        row.note ?? null,
        answer?.summary ?? null,
        answer?.category ?? null,
        answer?.action ?? null,
        answer?.deadline ?? null,
        answer?.importance ?? null,
        answer?.amount ?? null,
        answer?.currency ?? null,
        accountId,
        id
      )
  }

  tally(promptVersion: number): AnalysisTally {
    // Every count here is answered from an index alone.
    const count = (where: string): number =>
      (this.db.prepare(`SELECT COUNT(*) AS n FROM messages${where}`).get() as { n: number }).n
    const total =
      count('') -
      count(' WHERE fetched_at IS NULL AND fetch_error IS NULL') -
      count(' WHERE fetch_error IS NOT NULL')

    const rows = this.db
      .prepare(
        `SELECT status, category, COUNT(*) AS n FROM analysis
         WHERE prompt_version = ? GROUP BY status, category`
      )
      .all(promptVersion) as { status: string; category: string | null; n: number }[]

    let analyzed = 0
    let failed = 0
    const byCategory = new Map<string, number>()
    for (const row of rows) {
      analyzed += row.n
      if (row.status === 'failed') failed += row.n
      if (row.status === 'done' && row.category) byCategory.set(row.category, row.n)
    }
    const categories = MAIL_CATEGORIES.filter((category) => byCategory.has(category))
      .map((category) => ({ category, count: byCategory.get(category)! }))
      .sort((a, b) => b.count - a.count)
    return { total, analyzed, failed, categories }
  }

  /** The answers given most recently, newest first. */
  recent(promptVersion: number, limit: number): AnalyzedMessage[] {
    const rows = this.db
      .prepare(
        `SELECT a.account_id, a.message_id, a.summary, a.category, a.action, a.deadline,
                a.importance, a.amount, a.currency, m.internal_date, m.from_header, m.subject
         FROM analysis a
         JOIN messages m ON m.account_id = a.account_id AND m.id = a.message_id
         WHERE a.status = 'done' AND a.prompt_version = ?
         ORDER BY a.analyzed_at DESC
         LIMIT ?`
      )
      .all(promptVersion, limit) as unknown as RecentRow[]
    return rows.map((row) => ({
      accountId: row.account_id,
      id: row.message_id,
      receivedAt: row.internal_date,
      from: row.from_header,
      subject: row.subject,
      summary: row.summary,
      category: row.category,
      action: row.action,
      deadline: row.deadline,
      importance: row.importance,
      amount: row.amount,
      currency: row.currency
    }))
  }

  isPaused(): boolean {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(PAUSED_KEY) as
      | { value: string }
      | undefined
    return row?.value === '1'
  }

  setPaused(paused: boolean): void {
    this.db
      .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
      .run(PAUSED_KEY, paused ? '1' : '0')
  }
}

interface RecentRow {
  account_id: string
  message_id: string
  summary: string
  category: AnalyzedMessage['category']
  action: AnalyzedMessage['action']
  deadline: string | null
  importance: AnalyzedMessage['importance']
  amount: number | null
  currency: string | null
  internal_date: number | null
  from_header: string | null
  subject: string | null
}

function parseJson<T>(text: string | null, fallback: T): T {
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}
