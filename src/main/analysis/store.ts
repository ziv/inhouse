import {
  DEFAULT_CHAT_SETTINGS,
  readChatSettings,
  type AnalyzedMessage,
  type ChatSettings,
  type Tallies
} from '../../shared/analysis'
import { DEFAULT_DEFINITION } from '../../shared/default-definition'
import { validateDefinition, type Answer, type Answers, type Definition, type Field } from '../../shared/schema'
import { transaction, type Database } from '../db/database'
import type { MessageForAnalysis } from './prompt'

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

interface ValueRow {
  account_id: string
  message_id: string
  field_id: string
  option_id: string | null
  text_value: string | null
  number_value: number | null
  unit: string | null
  date_value: string | null
}

const PAUSED_KEY = 'analysis_paused'
const DEFINITION_KEY = 'definition'
const FINGERPRINT_KEY = 'answers_fingerprint'
const CHAT_KEY = 'chat'

/** Rows asked for in one statement when answers are fetched for a list of messages. */
const KEYS_PER_QUERY = 100

/** How a message is named when its answers are looked up. */
export const messageKey = (accountId: string, id: string): string => `${accountId}\n${id}`

/**
 * All reads and writes of what the model is asked and what it said.
 *
 * One rule holds everything together: every stored answer was given under the
 * fingerprint in settings, and that fingerprint is the stored definition's.
 * `saveDefinition` is the only way either changes, and when the fingerprint
 * changes it empties the answers in the same transaction.
 */
export class AnalysisStore {
  private readonly db: Database

  constructor(db: Database) {
    this.db = db
  }

  // ---- the queue

  /**
   * Downloaded messages the model has not been through, newest first. Only
   * ids, so that message bodies are read one at a time as they are needed.
   */
  pendingIds(limit: number): { accountId: string; id: string }[] {
    const rows = this.db
      .prepare(
        `SELECT m.account_id, m.id FROM messages m
         WHERE m.fetched_at IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM analysis_runs r
             WHERE r.account_id = m.account_id AND r.message_id = m.id
           )
         ORDER BY m.internal_date DESC
         LIMIT ?`
      )
      .all(limit) as { account_id: string; id: string }[]
    return rows.map((row) => ({ accountId: row.account_id, id: row.id }))
  }

  /** The newest downloaded messages, whether or not they have been analyzed. */
  newestIds(limit: number): { accountId: string; id: string }[] {
    const rows = this.db
      .prepare(
        `SELECT account_id, id FROM messages WHERE fetched_at IS NOT NULL
         ORDER BY internal_date DESC LIMIT ?`
      )
      .all(limit) as { account_id: string; id: string }[]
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

  // ---- writing answers

  saveDone(
    accountId: string,
    id: string,
    run: { modelId: string; now: number; durationMs: number },
    answers: Answers
  ): void {
    this.write(accountId, id, run.now, {
      status: 'done',
      modelId: run.modelId,
      durationMs: run.durationMs,
      answers
    })
  }

  /** For a message that needs no answer, such as one the owner sent. */
  saveSkipped(accountId: string, id: string, now: number, note: string): void {
    this.write(accountId, id, now, { status: 'skipped', note })
  }

  /** For a message the model gave no usable answer for. It is not tried again. */
  saveFailed(accountId: string, id: string, run: { modelId: string; now: number }, note: string): void {
    this.write(accountId, id, run.now, { status: 'failed', modelId: run.modelId, note })
  }

  private write(
    accountId: string,
    id: string,
    now: number,
    row: {
      status: 'done' | 'skipped' | 'failed'
      modelId?: string
      durationMs?: number
      note?: string
      answers?: Answers
    }
  ): void {
    transaction(this.db, () => {
      // Written only while the message still exists: its mailbox may have been
      // disconnected while the model was busy with it.
      const written = this.db
        .prepare(
          `INSERT OR REPLACE INTO analysis_runs
             (account_id, message_id, status, model_id, analyzed_at, duration_ms, note)
           SELECT ?, ?, ?, ?, ?, ?, ?
           WHERE EXISTS (SELECT 1 FROM messages WHERE account_id = ? AND id = ?)`
        )
        .run(
          accountId,
          id,
          row.status,
          row.modelId ?? null,
          now,
          row.durationMs ?? null,
          row.note ?? null,
          accountId,
          id
        )
      this.db
        .prepare('DELETE FROM analysis_values WHERE account_id = ? AND message_id = ?')
        .run(accountId, id)
      if (written.changes === 0 || !row.answers) return

      const insert = this.db.prepare(
        `INSERT INTO analysis_values
           (account_id, message_id, field_id, option_id, text_value, number_value, unit, date_value)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const [fieldId, answer] of Object.entries(row.answers)) {
        const value = toColumns(answer)
        insert.run(accountId, id, fieldId, value.option, value.text, value.number, value.unit, value.date)
      }
    })
  }

  // ---- reading answers

  /** How many messages are downloaded, dealt with, and failed. Answered from indexes alone. */
  counts(): { total: number; analyzed: number; failed: number } {
    const count = (sql: string): number => (this.db.prepare(sql).get() as { n: number }).n
    const total =
      count('SELECT COUNT(*) AS n FROM messages') -
      count('SELECT COUNT(*) AS n FROM messages WHERE fetched_at IS NULL AND fetch_error IS NULL') -
      count('SELECT COUNT(*) AS n FROM messages WHERE fetch_error IS NOT NULL')
    return {
      total,
      analyzed: count('SELECT COUNT(*) AS n FROM analysis_runs'),
      failed: count(`SELECT COUNT(*) AS n FROM analysis_runs WHERE status = 'failed'`)
    }
  }

  /** How often each value of the given choice questions was answered, most common first. */
  tallies(fieldIds: readonly string[]): Tallies {
    const tallies: Tallies = {}
    const query = this.db.prepare(
      `SELECT option_id, COUNT(*) AS n FROM analysis_values
       WHERE field_id = ? AND option_id IS NOT NULL
       GROUP BY option_id ORDER BY n DESC`
    )
    for (const fieldId of fieldIds) {
      const rows = query.all(fieldId) as { option_id: string; n: number }[]
      tallies[fieldId] = rows.map((row) => ({ optionId: row.option_id, count: row.n }))
    }
    return tallies
  }

  /** The answers for a list of messages, by `messageKey`. Messages without answers are absent. */
  answersFor(
    keys: readonly { accountId: string; id: string }[],
    definition: Definition
  ): Map<string, Answers> {
    const fields = new Map(definition.fields.map((field) => [field.id, field]))
    const found = new Map<string, Answers>()
    for (let start = 0; start < keys.length; start += KEYS_PER_QUERY) {
      const chunk = keys.slice(start, start + KEYS_PER_QUERY)
      const rows = this.db
        .prepare(
          `SELECT account_id, message_id, field_id, option_id, text_value, number_value, unit, date_value
           FROM analysis_values
           WHERE (account_id, message_id) IN (VALUES ${chunk.map(() => '(?, ?)').join(', ')})`
        )
        .all(...chunk.flatMap((key) => [key.accountId, key.id])) as unknown as ValueRow[]
      for (const row of rows) {
        const field = fields.get(row.field_id)
        const answer = field ? toAnswer(field, row) : null
        if (!answer) continue
        const key = messageKey(row.account_id, row.message_id)
        const answers = found.get(key) ?? {}
        answers[row.field_id] = answer
        found.set(key, answers)
      }
    }
    return found
  }

  /** The answers given most recently, newest first. */
  recent(limit: number, definition: Definition): AnalyzedMessage[] {
    const rows = this.db
      .prepare(
        `SELECT r.account_id, r.message_id, m.internal_date, m.from_header, m.subject
         FROM analysis_runs r
         JOIN messages m ON m.account_id = r.account_id AND m.id = r.message_id
         WHERE r.status = 'done'
         ORDER BY r.analyzed_at DESC
         LIMIT ?`
      )
      .all(limit) as {
      account_id: string
      message_id: string
      internal_date: number | null
      from_header: string | null
      subject: string | null
    }[]
    const answers = this.answersFor(
      rows.map((row) => ({ accountId: row.account_id, id: row.message_id })),
      definition
    )
    return rows.map((row) => ({
      accountId: row.account_id,
      id: row.message_id,
      receivedAt: row.internal_date,
      from: row.from_header,
      subject: row.subject,
      answers: answers.get(messageKey(row.account_id, row.message_id)) ?? {}
    }))
  }

  // ---- the definition

  /** The definition in use. The built-in one until the person saves their own. */
  loadDefinition(): Definition {
    const stored = this.getSetting(DEFINITION_KEY)
    if (stored !== null) {
      const result = validateDefinition(parseJson<unknown>(stored, null))
      if (result.ok) return result.definition
      // Unreadable settings must not stop the app; the built-in questions always work.
      console.warn('The stored definition could not be read; using the built-in one.', result.errors)
    }
    // Through the same tidying as a saved one, so both have the same form.
    const builtIn = validateDefinition(DEFAULT_DEFINITION)
    return builtIn.ok ? builtIn.definition : structuredClone(DEFAULT_DEFINITION)
  }

  /** The fingerprint the stored answers were given under, or null when none was recorded yet. */
  answersFingerprint(): string | null {
    return this.getSetting(FINGERPRINT_KEY)
  }

  /**
   * Stores the definition. When its fingerprint is not the one the answers
   * were given under, every answer is deleted with it, in one transaction.
   * Returns whether answers were deleted.
   */
  saveDefinition(definition: Definition, fingerprint: string): boolean {
    return transaction(this.db, () => {
      const changed = this.answersFingerprint() !== fingerprint
      if (changed) {
        this.db.exec('DELETE FROM analysis_values; DELETE FROM analysis_runs;')
        this.setSetting(FINGERPRINT_KEY, fingerprint)
      }
      this.setSetting(DEFINITION_KEY, JSON.stringify(definition))
      return changed
    })
  }

  /**
   * Records what the existing answers belong to, when that was not written
   * down before. Deletes nothing.
   */
  adoptFingerprint(fingerprint: string): void {
    this.setSetting(FINGERPRINT_KEY, fingerprint)
  }

  /** Deletes every answer, for when they no longer fit: another model, a changed template. */
  deleteAnswers(fingerprint: string): void {
    transaction(this.db, () => {
      this.db.exec('DELETE FROM analysis_values; DELETE FROM analysis_runs;')
      this.setSetting(FINGERPRINT_KEY, fingerprint)
    })
  }

  // ---- other settings

  loadChatSettings(): ChatSettings {
    const stored = this.getSetting(CHAT_KEY)
    return stored === null ? DEFAULT_CHAT_SETTINGS : readChatSettings(parseJson<unknown>(stored, null))
  }

  saveChatSettings(settings: ChatSettings): void {
    this.setSetting(CHAT_KEY, JSON.stringify(settings))
  }

  isPaused(): boolean {
    return this.getSetting(PAUSED_KEY) === '1'
  }

  setPaused(paused: boolean): void {
    this.setSetting(PAUSED_KEY, paused ? '1' : '0')
  }

  private getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    return row?.value ?? null
  }

  private setSetting(key: string, value: string): void {
    this.db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value)
  }
}

function toColumns(answer: Answer): {
  option: string | null
  text: string | null
  number: number | null
  unit: string | null
  date: string | null
} {
  const empty = { option: null, text: null, number: null, unit: null, date: null }
  switch (answer.type) {
    case 'choice':
      return { ...empty, option: answer.optionId }
    case 'text':
      return { ...empty, text: answer.text }
    case 'date':
      return { ...empty, date: answer.date }
    case 'money':
      return { ...empty, number: answer.amount, unit: answer.currency }
    case 'number':
      return { ...empty, number: answer.value }
    case 'yesno':
      return { ...empty, number: answer.value ? 1 : 0 }
  }
}

/** A stored value as an answer to its question, or null when it does not fit the question. */
function toAnswer(field: Field, row: ValueRow): Answer | null {
  switch (field.type) {
    case 'choice':
      return row.option_id !== null && field.options.some((option) => option.id === row.option_id)
        ? { type: 'choice', optionId: row.option_id }
        : null
    case 'text':
      return row.text_value ? { type: 'text', text: row.text_value } : null
    case 'date':
      return row.date_value ? { type: 'date', date: row.date_value } : null
    case 'money':
      return row.number_value !== null && row.unit
        ? { type: 'money', amount: row.number_value, currency: row.unit }
        : null
    case 'number':
      return row.number_value !== null ? { type: 'number', value: row.number_value } : null
    case 'yesno':
      return row.number_value !== null ? { type: 'yesno', value: row.number_value === 1 } : null
  }
}

function parseJson<T>(text: string | null, fallback: T): T {
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}
