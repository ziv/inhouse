import type { SyncRange } from '../../shared/types'
import { transaction, type Database } from '../db/database'
import type { ParsedMessage } from './parse'

export interface SyncRecord {
  accountId: string
  range: SyncRange
  /** Epoch seconds; null means all mail. */
  afterEpoch: number | null
  /** Epoch seconds the listing in progress starts from; null means from the start of the range. */
  listAfter: number | null
  phase: 'listing' | 'downloading' | 'done'
  paused: boolean
  pageToken: string | null
  error: string | null
  needsSignIn: boolean
  /** Epoch ms of the last time the download ran to its end; null if it never has. */
  finishedAt: number | null
}

interface SyncRow {
  account_id: string
  range: string
  after_epoch: number | null
  list_after: number | null
  phase: string
  paused: number
  page_token: string | null
  error: string | null
  needs_sign_in: number
  finished_at: number | null
}

/** All reads and writes of downloaded mail and of download progress. */
export class MailStore {
  private readonly db: Database

  constructor(db: Database) {
    this.db = db
  }

  // ---- download progress

  getSync(accountId: string): SyncRecord | null {
    const row = this.db
      .prepare('SELECT * FROM sync_state WHERE account_id = ?')
      .get(accountId) as SyncRow | undefined
    return row ? toSyncRecord(row) : null
  }

  listSyncs(): SyncRecord[] {
    return (this.db.prepare('SELECT * FROM sync_state').all() as unknown as SyncRow[]).map(
      toSyncRecord
    )
  }

  /** Records the chosen range and starts over from the listing phase. Downloaded mail is kept. */
  beginSync(accountId: string, range: SyncRange, afterEpoch: number | null, now: number): void {
    this.db
      .prepare(
        `INSERT INTO sync_state (account_id, range, after_epoch, phase, started_at)
         VALUES (?, ?, ?, 'listing', ?)
         ON CONFLICT (account_id) DO UPDATE SET
           range = excluded.range, after_epoch = excluded.after_epoch, list_after = NULL,
           phase = 'listing', paused = 0, page_token = NULL, error = NULL, needs_sign_in = 0,
           started_at = excluded.started_at, finished_at = NULL`
      )
      .run(accountId, range, afterEpoch, now)
  }

  /**
   * Starts a listing of the mail from `listAfter` on, to pick up what arrived
   * since the last download. The range and the downloaded mail stay as they are.
   */
  beginNewMailCheck(accountId: string, listAfter: number | null, now: number): void {
    this.db
      .prepare(
        `UPDATE sync_state SET
           list_after = ?, phase = 'listing', paused = 0, page_token = NULL, error = NULL,
           needs_sign_in = 0, started_at = ?
         WHERE account_id = ?`
      )
      .run(listAfter, now, accountId)
  }

  /** When the newest stored message of a mailbox arrived, in epoch ms; null without mail. */
  newestDate(accountId: string): number | null {
    const row = this.db
      .prepare('SELECT MAX(internal_date) AS newest FROM messages WHERE account_id = ?')
      .get(accountId) as { newest: number | null }
    return row.newest
  }

  setPageToken(accountId: string, pageToken: string | null): void {
    this.db
      .prepare('UPDATE sync_state SET page_token = ? WHERE account_id = ?')
      .run(pageToken, accountId)
  }

  startDownloading(accountId: string): void {
    this.db
      .prepare(
        `UPDATE sync_state SET phase = 'downloading', page_token = NULL WHERE account_id = ?`
      )
      .run(accountId)
  }

  finish(accountId: string, now: number): void {
    this.db
      .prepare(`UPDATE sync_state SET phase = 'done', finished_at = ? WHERE account_id = ?`)
      .run(now, accountId)
  }

  setPaused(accountId: string, paused: boolean): void {
    this.db
      .prepare('UPDATE sync_state SET paused = ? WHERE account_id = ?')
      .run(paused ? 1 : 0, accountId)
  }

  setError(accountId: string, error: string | null, needsSignIn = false): void {
    this.db
      .prepare('UPDATE sync_state SET error = ?, needs_sign_in = ? WHERE account_id = ?')
      .run(error, needsSignIn ? 1 : 0, accountId)
  }

  // ---- messages

  /** Remembers messages that exist in the mailbox. Ones already known are left alone. */
  addListed(accountId: string, messages: { id: string; threadId: string }[]): void {
    if (messages.length === 0) return
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO messages (account_id, id, thread_id) VALUES (?, ?, ?)'
    )
    transaction(this.db, () => {
      for (const message of messages) insert.run(accountId, message.id, message.threadId)
    })
  }

  /** Ids of listed messages whose content has not been downloaded yet. */
  pendingIds(accountId: string, limit: number): string[] {
    const rows = this.db
      .prepare(
        `SELECT id FROM messages
         WHERE account_id = ? AND fetched_at IS NULL AND fetch_error IS NULL
         LIMIT ?`
      )
      .all(accountId, limit) as { id: string }[]
    return rows.map((row) => row.id)
  }

  saveMessage(accountId: string, message: ParsedMessage, now: number): void {
    this.db
      .prepare(
        `UPDATE messages SET
           thread_id = ?, fetched_at = ?, fetch_error = NULL, internal_date = ?, history_id = ?,
           label_ids = ?, size_estimate = ?, snippet = ?, subject = ?, from_header = ?,
           to_header = ?, cc_header = ?, date_header = ?, message_id_header = ?, headers = ?,
           body_text = ?, body_html = ?, attachments = ?
         WHERE account_id = ? AND id = ?`
      )
      .run(
        message.threadId,
        now,
        message.internalDate,
        message.historyId,
        JSON.stringify(message.labelIds),
        message.sizeEstimate,
        message.snippet,
        message.subject,
        message.from,
        message.to,
        message.cc,
        message.date,
        message.messageIdHeader,
        JSON.stringify(message.headers),
        message.bodyText,
        message.bodyHtml,
        JSON.stringify(message.attachments),
        accountId,
        message.id
      )
  }

  /** For a message that can never be downloaded, such as one deleted after it was listed. */
  markFailed(accountId: string, id: string, reason: string): void {
    this.db
      .prepare('UPDATE messages SET fetch_error = ? WHERE account_id = ? AND id = ?')
      .run(reason, accountId, id)
  }

  /** `found` counts every message in range; `downloaded` the ones stored with content. */
  counts(accountId: string): { found: number; downloaded: number } {
    // Each count is answered from an index alone, so this stays fast on a large mailbox.
    const count = (where: string): number =>
      (
        this.db
          .prepare(`SELECT COUNT(*) AS n FROM messages WHERE account_id = ?${where}`)
          .get(accountId) as { n: number }
      ).n
    const listed = count('')
    const pending = count(' AND fetched_at IS NULL AND fetch_error IS NULL')
    const failed = count(' AND fetch_error IS NOT NULL')
    return { found: listed - failed, downloaded: listed - pending - failed }
  }

  /**
   * Removes all downloaded mail, every answer about it and the record of what
   * was downloaded, for every mailbox. The file is then rebuilt, so the deleted
   * mail is not left behind in its unused pages.
   */
  clearAll(): void {
    transaction(this.db, () => {
      this.db.exec(
        'DELETE FROM messages; DELETE FROM analysis_runs; DELETE FROM analysis_values; DELETE FROM sync_state;'
      )
    })
    this.db.exec('VACUUM')
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }

  /** Removes everything stored for a mailbox. */
  deleteAccount(accountId: string): void {
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM messages WHERE account_id = ?').run(accountId)
      this.db.prepare('DELETE FROM analysis_runs WHERE account_id = ?').run(accountId)
      this.db.prepare('DELETE FROM analysis_values WHERE account_id = ?').run(accountId)
      this.db.prepare('DELETE FROM sync_state WHERE account_id = ?').run(accountId)
    })
  }
}

function toSyncRecord(row: SyncRow): SyncRecord {
  return {
    accountId: row.account_id,
    range: row.range as SyncRange,
    afterEpoch: row.after_epoch,
    listAfter: row.list_after,
    phase: row.phase as SyncRecord['phase'],
    paused: row.paused === 1,
    pageToken: row.page_token,
    error: row.error,
    needsSignIn: row.needs_sign_in === 1,
    finishedAt: row.finished_at
  }
}
