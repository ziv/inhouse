import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GmailClient } from '../src/main/providers/gmail/client'
import { MailStore } from '../src/main/mail/store'
import { runSync } from '../src/main/mail/sync'
import { rangeStart, widened, widerRanges } from '../src/shared/range'
import { SYNC_RANGES } from '../src/shared/types'
import { ACCOUNT, addMessage, memoryDatabase } from './helpers'

const DAY_S = 24 * 60 * 60

/** A made-up mailbox: messages with an id and the moment they arrived, in epoch seconds. */
function mailbox(messages: { id: string; at: number }[]) {
  const asked: (number | null)[] = []
  const fetched: string[] = []
  const client: GmailClient = {
    listMessages: async ({ afterEpoch }) => {
      asked.push(afterEpoch)
      return {
        messages: messages
          .filter((message) => afterEpoch === null || message.at > afterEpoch)
          .map((message) => ({ id: message.id, threadId: `t-${message.id}` })),
        nextPageToken: null
      }
    },
    getMessage: async (id) => {
      fetched.push(id)
      const found = messages.find((message) => message.id === id)!
      return { id, threadId: `t-${id}`, internalDate: String(found.at * 1000) }
    },
    getAttachmentData: async () => ''
  }
  return { client, asked, fetched }
}

const download = (store: MailStore, client: GmailClient): Promise<void> =>
  runSync({
    accountId: ACCOUNT,
    store,
    client,
    signal: new AbortController().signal,
    onProgress: () => {}
  })

test('a check for new mail lists only from the given moment and fetches only what is missing', async () => {
  const store = new MailStore(memoryDatabase())
  const messages = [
    { id: 'old', at: 100 * DAY_S },
    { id: 'mid', at: 200 * DAY_S }
  ]
  const first = mailbox(messages)
  store.beginSync(ACCOUNT, 'year', 50 * DAY_S, 1)
  await download(store, first.client)
  assert.deepEqual(first.asked, [50 * DAY_S])
  assert.deepEqual(first.fetched.sort(), ['mid', 'old'])
  assert.equal(store.getSync(ACCOUNT)?.phase, 'done')
  assert.equal(store.newestDate(ACCOUNT), 200 * DAY_S * 1000)

  const later = mailbox([...messages, { id: 'new', at: 201 * DAY_S }])
  store.beginNewMailCheck(ACCOUNT, 199 * DAY_S, 2)
  assert.equal(store.getSync(ACCOUNT)?.phase, 'listing')
  await download(store, later.client)
  assert.deepEqual(later.asked, [199 * DAY_S])
  assert.deepEqual(later.fetched, ['new'])
  assert.deepEqual(store.counts(ACCOUNT), { found: 3, downloaded: 3 })
  // The range itself is as it was chosen.
  assert.equal(store.getSync(ACCOUNT)?.afterEpoch, 50 * DAY_S)
})

test('a wider range lists from its own start again and keeps the mail already here', async () => {
  const store = new MailStore(memoryDatabase())
  const messages = [
    { id: 'older', at: 10 * DAY_S },
    { id: 'old', at: 100 * DAY_S }
  ]
  store.beginSync(ACCOUNT, 'month', 50 * DAY_S, 1)
  await download(store, mailbox(messages).client)
  assert.deepEqual(store.counts(ACCOUNT), { found: 1, downloaded: 1 })

  // Left over from a check for new mail; a new range must not inherit it.
  store.beginNewMailCheck(ACCOUNT, 99 * DAY_S, 2)
  store.beginSync(ACCOUNT, 'all', null, 3)
  const wider = mailbox(messages)
  await download(store, wider.client)
  assert.deepEqual(wider.asked, [null])
  assert.deepEqual(wider.fetched, ['older'])
  assert.deepEqual(store.counts(ACCOUNT), { found: 2, downloaded: 2 })
})

test('a download only ever reaches further back', () => {
  const year = { range: 'year', afterEpoch: 1000 } as const
  assert.deepEqual(widened(null, 'week', 5000), { range: 'week', afterEpoch: 5000 })
  assert.deepEqual(widened(year, 'week', 5000), year)
  assert.deepEqual(widened(year, 'decade', 10), { range: 'decade', afterEpoch: 10 })
  assert.deepEqual(widened(year, 'all', null), { range: 'all', afterEpoch: null })
  const all = { range: 'all', afterEpoch: null } as const
  assert.deepEqual(widened(all, 'year', 1000), all)
})

test('only periods that reach further back are offered', () => {
  const now = new Date(Date.UTC(2026, 11, 3))
  const monthAgo = rangeStart('month', now)! * 1000
  assert.deepEqual(widerRanges(SYNC_RANGES, monthAgo, now), ['year', 'decade', 'all'])
  // A month chosen two months ago: the last month no longer reaches it either.
  assert.deepEqual(widerRanges(SYNC_RANGES, Date.UTC(2026, 8, 3), now), ['year', 'decade', 'all'])
  assert.deepEqual(widerRanges(SYNC_RANGES, rangeStart('day', now)! * 1000, now), [
    'week',
    'month',
    'year',
    'decade',
    'all'
  ])
  assert.deepEqual(widerRanges(SYNC_RANGES, null, now), [])
})

test('clearing removes the mail, the answers and the record of the download for every mailbox', () => {
  const db = memoryDatabase()
  const store = new MailStore(db)
  addMessage(db, { id: 'a' })
  addMessage(db, { id: 'b', accountId: 'other' })
  store.beginSync(ACCOUNT, 'month', 1, 1)
  store.beginSync('other', 'all', null, 1)
  db.prepare(
    `INSERT INTO analysis_runs (account_id, message_id, status, analyzed_at) VALUES (?, 'a', 'done', 1)`
  ).run(ACCOUNT)
  db.prepare(
    `INSERT INTO analysis_values (account_id, message_id, field_id, text_value) VALUES (?, 'a', 'summary', 'x')`
  ).run(ACCOUNT)
  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('kept', '1')`).run()

  store.clearAll()

  const count = (table: string): number =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
  for (const table of ['messages', 'analysis_runs', 'analysis_values', 'sync_state']) {
    assert.equal(count(table), 0, table)
  }
  assert.deepEqual(store.listSyncs(), [])
  // Settings, such as the questions, are not mail.
  assert.equal(count('settings'), 1)
})
