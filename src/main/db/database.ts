import { DatabaseSync } from 'node:sqlite'

// Uses the SQLite that ships inside Node (and so inside Electron), which avoids
// a native module that would need rebuilding for every Electron version.

export type Database = DatabaseSync

/**
 * Schema changes, oldest first. Never edit an entry that has shipped; add a new
 * one. The database remembers how many it has applied in `user_version`.
 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE messages (
    account_id        TEXT NOT NULL,
    id                TEXT NOT NULL,   -- Gmail message id
    thread_id         TEXT NOT NULL,

    -- Everything below is NULL until the message content has been downloaded.
    fetched_at        INTEGER,         -- epoch ms
    fetch_error       TEXT,            -- set when the message can never be downloaded
    internal_date     INTEGER,         -- epoch ms, when Gmail received it
    history_id        TEXT,
    label_ids         TEXT,            -- JSON array of Gmail label ids
    size_estimate     INTEGER,
    snippet           TEXT,
    subject           TEXT,
    from_header       TEXT,
    to_header         TEXT,
    cc_header         TEXT,
    date_header       TEXT,
    message_id_header TEXT,
    headers           TEXT,            -- JSON array of { name, value }, in original order
    body_text         TEXT,
    body_html         TEXT,
    attachments       TEXT,            -- JSON array of { filename, mimeType, size, attachmentId }

    PRIMARY KEY (account_id, id)
  );

  -- Small partial indexes so progress can be counted without reading message bodies.
  CREATE INDEX messages_pending ON messages (account_id)
    WHERE fetched_at IS NULL AND fetch_error IS NULL;
  CREATE INDEX messages_failed ON messages (account_id)
    WHERE fetch_error IS NOT NULL;
  CREATE INDEX messages_by_date ON messages (account_id, internal_date);
  CREATE INDEX messages_by_thread ON messages (account_id, thread_id);

  CREATE TABLE sync_state (
    account_id    TEXT PRIMARY KEY,
    range         TEXT NOT NULL,
    after_epoch   INTEGER,             -- seconds; NULL means all mail
    phase         TEXT NOT NULL,       -- listing | downloading | done
    paused        INTEGER NOT NULL DEFAULT 0,
    page_token    TEXT,                -- where the listing phase got to
    error         TEXT,
    needs_sign_in INTEGER NOT NULL DEFAULT 0,
    started_at    INTEGER NOT NULL,
    finished_at   INTEGER
  );
  `,
  `
  -- What the local model said about a message. One row per message; redone
  -- when the questions change (a newer prompt_version).
  CREATE TABLE analysis (
    account_id     TEXT NOT NULL,
    message_id     TEXT NOT NULL,
    prompt_version INTEGER NOT NULL,
    model_id       TEXT,               -- NULL when no model was asked
    analyzed_at    INTEGER NOT NULL,   -- epoch ms
    duration_ms    INTEGER,
    status         TEXT NOT NULL,      -- done | skipped | failed
    note           TEXT,               -- why it was skipped or failed

    -- The answer; NULL unless status is 'done'.
    summary        TEXT,
    category       TEXT,
    action         TEXT,
    deadline       TEXT,               -- YYYY-MM-DD
    importance     TEXT,
    amount         REAL,
    currency       TEXT,

    PRIMARY KEY (account_id, message_id)
  );

  -- Lets progress and the per-category counts be read without touching the rows.
  CREATE INDEX analysis_tally ON analysis (prompt_version, status, category);
  CREATE INDEX analysis_recent ON analysis (analyzed_at) WHERE status = 'done';

  -- Analysis works through mail newest first, across mailboxes.
  CREATE INDEX messages_by_received ON messages (internal_date);

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  -- What the model is asked became something the person can edit, so answers
  -- are no longer columns. One row per message the model has been through, and
  -- one row per answer; an answer of "none" has no row. Every row here belongs
  -- to the definition whose fingerprint is in settings ('answers_fingerprint'):
  -- when the definition changes, both tables are emptied.
  CREATE TABLE analysis_runs (
    account_id   TEXT NOT NULL,
    message_id   TEXT NOT NULL,
    status       TEXT NOT NULL,        -- done | skipped | failed
    model_id     TEXT,                 -- NULL when no model was asked
    analyzed_at  INTEGER NOT NULL,     -- epoch ms
    duration_ms  INTEGER,
    note         TEXT,                 -- why it was skipped or failed
    PRIMARY KEY (account_id, message_id)
  );
  CREATE INDEX analysis_runs_status ON analysis_runs (status);
  CREATE INDEX analysis_runs_recent ON analysis_runs (analyzed_at) WHERE status = 'done';

  CREATE TABLE analysis_values (
    account_id    TEXT NOT NULL,
    message_id    TEXT NOT NULL,
    field_id      TEXT NOT NULL,
    option_id     TEXT,                -- a choice
    text_value    TEXT,                -- free text
    number_value  REAL,                -- money, a number; 1 or 0 for yes or no
    unit          TEXT,                -- money: the currency
    date_value    TEXT,                -- YYYY-MM-DD
    PRIMARY KEY (account_id, message_id, field_id)
  );
  CREATE INDEX analysis_values_by_option ON analysis_values (field_id, option_id);
  CREATE INDEX analysis_values_by_date ON analysis_values (field_id, date_value);
  CREATE INDEX analysis_values_by_number ON analysis_values (field_id, number_value);

  -- Answers given to the six fixed questions are kept, under the ids the
  -- default definition uses for them.
  INSERT INTO analysis_runs (account_id, message_id, status, model_id, analyzed_at, duration_ms, note)
    SELECT account_id, message_id, status, model_id, analyzed_at, duration_ms, note FROM analysis;
  INSERT INTO analysis_values (account_id, message_id, field_id, text_value)
    SELECT account_id, message_id, 'summary', summary FROM analysis
    WHERE status = 'done' AND summary IS NOT NULL;
  INSERT INTO analysis_values (account_id, message_id, field_id, option_id)
    SELECT account_id, message_id, 'category', category FROM analysis
    WHERE status = 'done' AND category IS NOT NULL;
  INSERT INTO analysis_values (account_id, message_id, field_id, option_id)
    SELECT account_id, message_id, 'action', action FROM analysis
    WHERE status = 'done' AND action IS NOT NULL;
  INSERT INTO analysis_values (account_id, message_id, field_id, option_id)
    SELECT account_id, message_id, 'importance', importance FROM analysis
    WHERE status = 'done' AND importance IS NOT NULL;
  INSERT INTO analysis_values (account_id, message_id, field_id, date_value)
    SELECT account_id, message_id, 'deadline', deadline FROM analysis
    WHERE status = 'done' AND deadline IS NOT NULL;
  INSERT INTO analysis_values (account_id, message_id, field_id, number_value, unit)
    SELECT account_id, message_id, 'amount', amount, currency FROM analysis
    WHERE status = 'done' AND amount IS NOT NULL AND currency IS NOT NULL;

  DROP TABLE analysis;
  `,
  `
  -- A check for new mail lists only from here on (seconds), not the whole
  -- range. NULL means the listing covers the range from its start.
  ALTER TABLE sync_state ADD COLUMN list_after INTEGER;
  `
]

export function openDatabase(path: string): Database {
  const db = new DatabaseSync(path)
  // WAL keeps readers and the writer from blocking each other and survives crashes.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;')
  migrate(db)
  return db
}

function migrate(db: Database): void {
  const applied = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  for (let version = applied; version < MIGRATIONS.length; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]!)
      db.exec(`PRAGMA user_version = ${version + 1}`)
    })
  }
}

export function transaction<T>(db: Database, work: () => T): T {
  db.exec('BEGIN')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
