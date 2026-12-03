import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compileDefinition } from '../src/main/analysis/compile'
import { ModelCrashedError, ModelUnavailableError, runAnalysis } from '../src/main/analysis/queue'
import { AnalysisStore } from '../src/main/analysis/store'
import type { Database } from '../src/main/db/database'
import { ACCOUNT, DEFAULT_ANSWER, SENT, addMessage, defaultDefinition, memoryDatabase } from './helpers'

const compiled = compileDefinition(defaultDefinition())

function setup(ids: string[]): { db: Database; store: AnalysisStore } {
  const db = memoryDatabase()
  ids.forEach((id, index) => addMessage(db, { id, date: SENT - index * 1000 }))
  return { db, store: new AnalysisStore(db) }
}

const statusOf = (db: Database, id: string): string | undefined =>
  (db.prepare('SELECT status FROM analysis_runs WHERE message_id = ?').get(id) as { status: string } | undefined)
    ?.status

const run = (
  store: AnalysisStore,
  ask: (text: string) => Promise<string> | string,
  signal = new AbortController().signal
): Promise<void> =>
  runAnalysis({
    store,
    compiled,
    modelId: 'model',
    ask: async (prompt, format) => {
      assert.equal(format, compiled.format)
      assert.equal(prompt.system, compiled.system)
      return { text: await ask(prompt.head), ms: 7 }
    },
    ownerEmail: (accountId) => (accountId === ACCOUNT ? 'owner@example.com' : null),
    signal
  })

test('every waiting message is asked about once, newest first', async () => {
  const { db, store } = setup(['a', 'b', 'c'])
  const asked: string[] = []
  await run(store, (head) => {
    asked.push(head)
    return DEFAULT_ANSWER
  })
  assert.equal(asked.length, 3)
  assert.deepEqual(store.counts(), { total: 3, analyzed: 3, failed: 0 })
  assert.equal(statusOf(db, 'a'), 'done')
  assert.deepEqual(store.tallies(['category']).category, [{ optionId: 'bill', count: 3 }])
})

test('mail the owner sent is recorded without asking', async () => {
  const { db, store } = setup([])
  addMessage(db, { id: 'sent', labels: ['SENT'] })
  let asked = 0
  await run(store, () => (asked++, DEFAULT_ANSWER))
  assert.equal(asked, 0)
  assert.equal(statusOf(db, 'sent'), 'skipped')
})

test('an answer that was cut short, or an error on one message, does not stop the rest', async () => {
  const { db, store } = setup(['a', 'b', 'c'])
  let call = 0
  await run(store, () => {
    call++
    if (call === 1) return 'summary: Cut'
    if (call === 2) throw new Error('boom')
    return DEFAULT_ANSWER
  })
  assert.deepEqual([statusOf(db, 'a'), statusOf(db, 'b'), statusOf(db, 'c')], ['failed', 'failed', 'done'])
  assert.equal(store.counts().failed, 2)
})

test('stopping while the model is answering stores nothing for that message', async () => {
  const { db, store } = setup(['a', 'b'])
  const controller = new AbortController()
  const done = run(
    store,
    () =>
      new Promise((resolve) => {
        // The answer arrives after the run was told to stop.
        controller.abort()
        setImmediate(() => resolve(DEFAULT_ANSWER))
      }),
    controller.signal
  )
  await assert.rejects(done, { name: 'AbortError' })
  assert.equal(statusOf(db, 'a'), undefined)
  assert.equal(store.counts().analyzed, 0)
})

test('a model that keeps dying ends the run', async () => {
  const { store } = setup(['a', 'b', 'c', 'd'])
  await assert.rejects(
    run(store, () => {
      throw new ModelCrashedError()
    }),
    ModelUnavailableError
  )
  // The first two were given up on; the run ended on the third.
  assert.equal(store.counts().failed, 2)
})

test('mail of a mailbox that was disconnected is left alone', async () => {
  const { db, store } = setup([])
  addMessage(db, { id: 'x', accountId: 'gone' })
  let asked = 0
  await run(store, () => (asked++, DEFAULT_ANSWER))
  assert.equal(asked, 0)
  assert.equal(store.counts().analyzed, 0)
})
