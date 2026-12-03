import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { compileDefinition } from '../src/main/analysis/compile'
import { AnalysisStore, messageKey } from '../src/main/analysis/store'
import { MIGRATIONS, openDatabase } from '../src/main/db/database'
import type { Answers } from '../src/shared/schema'
import { ACCOUNT, DEFAULT_ANSWER, SENT, addMessage, defaultDefinition, memoryDatabase } from './helpers'

const compiled = compileDefinition(defaultDefinition())
const ANSWERS = compiled.parse(DEFAULT_ANSWER, SENT) as Answers
const RUN = { modelId: 'model', now: 1000, durationMs: 5000 }

test('answers are stored one row each and read back as given', () => {
  const db = memoryDatabase()
  const store = new AnalysisStore(db)
  addMessage(db, { id: 'a' })
  addMessage(db, { id: 'b', date: SENT - 1000 })
  addMessage(db, { id: 'pending', fetched: false })

  assert.deepEqual(store.pendingIds(10), [
    { accountId: ACCOUNT, id: 'a' },
    { accountId: ACCOUNT, id: 'b' }
  ])
  store.saveDone(ACCOUNT, 'a', RUN, ANSWERS)
  store.saveSkipped(ACCOUNT, 'b', 1000, 'sent')

  assert.deepEqual(store.pendingIds(10), [])
  assert.deepEqual(store.counts(), { total: 2, analyzed: 2, failed: 0 })
  const found = store.answersFor(
    [
      { accountId: ACCOUNT, id: 'a' },
      { accountId: ACCOUNT, id: 'b' }
    ],
    compiled.definition
  )
  assert.deepEqual(found.get(messageKey(ACCOUNT, 'a')), ANSWERS)
  assert.equal(found.has(messageKey(ACCOUNT, 'b')), false)
  assert.deepEqual(store.tallies(['category', 'action']), {
    category: [{ optionId: 'bill', count: 1 }],
    action: [{ optionId: 'do', count: 1 }]
  })
  assert.deepEqual(store.recent(5, compiled.definition)[0]?.answers, ANSWERS)
})

test('an answer of "none" has no row, and a second answer replaces the first', () => {
  const db = memoryDatabase()
  const store = new AnalysisStore(db)
  addMessage(db, { id: 'a' })
  store.saveDone(ACCOUNT, 'a', RUN, ANSWERS)
  const fewer = compiled.parse(
    DEFAULT_ANSWER.replace('deadline: 2026-11-27', 'deadline: none').replace('amount: 40 USD', 'amount: none'),
    SENT
  ) as Answers
  store.saveDone(ACCOUNT, 'a', RUN, fewer)

  const rows = db.prepare('SELECT field_id FROM analysis_values ORDER BY field_id').all()
  assert.deepEqual(
    rows.map((row) => row.field_id),
    ['action', 'category', 'importance', 'summary']
  )
})

test('an answer for a message that was deleted meanwhile is not stored', () => {
  const db = memoryDatabase()
  const store = new AnalysisStore(db)
  store.saveDone(ACCOUNT, 'gone', RUN, ANSWERS)
  assert.equal(store.counts().analyzed, 0)
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM analysis_values').get() as { n: number }).n, 0)
})

test('a stored value that no longer fits its question is left out', () => {
  const db = memoryDatabase()
  const store = new AnalysisStore(db)
  addMessage(db, { id: 'a' })
  store.saveDone(ACCOUNT, 'a', RUN, { ...ANSWERS, category: { type: 'choice', optionId: 'no-such-option' } })
  const answers = store.answersFor([{ accountId: ACCOUNT, id: 'a' }], compiled.definition)
  assert.equal(answers.get(messageKey(ACCOUNT, 'a'))?.category, undefined)
  assert.equal(answers.get(messageKey(ACCOUNT, 'a'))?.action?.type, 'choice')
})

test('saving a definition deletes every answer exactly when its fingerprint differs', () => {
  const db = memoryDatabase()
  const store = new AnalysisStore(db)
  addMessage(db, { id: 'a' })
  store.adoptFingerprint('one')
  store.saveDone(ACCOUNT, 'a', RUN, ANSWERS)

  const shown = defaultDefinition()
  shown.display.listChips = ['importance']
  assert.equal(store.saveDefinition(shown, 'one'), false)
  assert.equal(store.counts().analyzed, 1)
  assert.deepEqual(store.loadDefinition().display.listChips, ['importance'])

  const asked = defaultDefinition()
  asked.instructions = 'Sort this email.'
  assert.equal(store.saveDefinition(asked, 'two'), true)
  assert.equal(store.counts().analyzed, 0)
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM analysis_values').get() as { n: number }).n, 0)
  assert.equal(store.answersFingerprint(), 'two')
  assert.equal(store.loadDefinition().instructions, 'Sort this email.')
  // The message is waiting to be asked about again.
  assert.deepEqual(store.pendingIds(10), [{ accountId: ACCOUNT, id: 'a' }])
})

test('with nothing saved, or something unreadable, the built-in questions are used', () => {
  const db = memoryDatabase()
  const store = new AnalysisStore(db)
  assert.deepEqual(store.loadDefinition(), defaultDefinition())
  db.prepare(`INSERT INTO settings (key, value) VALUES ('definition', '{"fields": 3}')`).run()
  const warn = console.warn
  console.warn = () => {}
  try {
    assert.deepEqual(store.loadDefinition(), defaultDefinition())
  } finally {
    console.warn = warn
  }
})

test('a database from before editable questions keeps its answers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'inhouse-test-'))
  const path = join(dir, 'mail.sqlite')
  try {
    // The schema as it shipped: the first two migrations only.
    const old = new DatabaseSync(path)
    old.exec(MIGRATIONS[0]!)
    old.exec(MIGRATIONS[1]!)
    old.exec('PRAGMA user_version = 2')
    for (const id of ['done', 'bare', 'skipped', 'failed', 'waiting']) addMessage(old, { id })
    const insert = old.prepare(
      `INSERT INTO analysis
         (account_id, message_id, prompt_version, model_id, analyzed_at, duration_ms, status, note,
          summary, category, action, deadline, importance, amount, currency)
       VALUES (?, ?, 3, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    insert.run(ACCOUNT, 'done', 'qwen3.5-9b', 50, 5200, 'done', null,
      'חשבון חשמל על סך 412.50 ש"ח', 'bill', 'do', '2026-12-01', 'high', 412.5, 'ILS')
    insert.run(ACCOUNT, 'bare', 'qwen3.5-9b', 60, 4100, 'done', null,
      'A newsletter issue.', 'newsletter', 'none', null, 'low', null, null)
    insert.run(ACCOUNT, 'skipped', null, 70, null, 'skipped', 'sent',
      null, null, null, null, null, null, null)
    insert.run(ACCOUNT, 'failed', 'qwen3.5-9b', 80, null, 'failed', 'The answer was incomplete.',
      null, null, null, null, null, null, null)
    old.close()

    const db = openDatabase(path)
    const store = new AnalysisStore(db)
    assert.equal((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version, MIGRATIONS.length)
    assert.equal(db.prepare(`SELECT name FROM sqlite_master WHERE name = 'analysis'`).get(), undefined)
    assert.deepEqual(store.counts(), { total: 5, analyzed: 4, failed: 1 })
    assert.deepEqual(store.pendingIds(10), [{ accountId: ACCOUNT, id: 'waiting' }])

    const answers = store.answersFor(
      ['done', 'bare', 'skipped', 'failed'].map((id) => ({ accountId: ACCOUNT, id })),
      defaultDefinition()
    )
    assert.deepEqual(answers.get(messageKey(ACCOUNT, 'done')), {
      summary: { type: 'text', text: 'חשבון חשמל על סך 412.50 ש"ח' },
      category: { type: 'choice', optionId: 'bill' },
      action: { type: 'choice', optionId: 'do' },
      deadline: { type: 'date', date: '2026-12-01' },
      amount: { type: 'money', amount: 412.5, currency: 'ILS' },
      importance: { type: 'choice', optionId: 'high' }
    })
    assert.deepEqual(Object.keys(answers.get(messageKey(ACCOUNT, 'bare')) ?? {}).sort(), [
      'action',
      'category',
      'importance',
      'summary'
    ])
    assert.equal(answers.size, 2)
    const run = db
      .prepare(`SELECT model_id, duration_ms, note FROM analysis_runs WHERE message_id = 'failed'`)
      .get()
    assert.deepEqual({ ...run }, { model_id: 'qwen3.5-9b', duration_ms: null, note: 'The answer was incomplete.' })
    // Nothing was ever recorded about which questions these answer.
    assert.equal(store.answersFingerprint(), null)
    db.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
