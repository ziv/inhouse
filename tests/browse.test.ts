import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildChatPrompt, chatSystemPrompt, describeRow } from '../src/main/analysis/chat'
import { AnalysisStore } from '../src/main/analysis/store'
import { MailBrowser } from '../src/main/mail/browse'
import { toFilter } from '../src/main/mail/filter'
import { DEFAULT_CHAT_SETTINGS } from '../src/shared/analysis'
import type { MailFilter } from '../src/shared/mail'
import type { Answers } from '../src/shared/schema'
import { ACCOUNT, SENT, addMessage, defaultDefinition, memoryDatabase } from './helpers'

const definition = defaultDefinition()
definition.fields.push({ id: 'urgent', type: 'yesno', name: 'urgent', question: 'is it urgent', enabled: true })
definition.display.chat.push('urgent')

const DAY = 24 * 60 * 60 * 1000
const RUN = { modelId: 'model', now: 1, durationMs: 1 }

const answers = (over: Answers): Answers => ({
  summary: { type: 'text', text: 'A plain message.' },
  category: { type: 'choice', optionId: 'personal' },
  action: { type: 'choice', optionId: 'none' },
  importance: { type: 'choice', optionId: 'normal' },
  urgent: { type: 'yesno', value: false },
  ...over
})

function setup(): MailBrowser {
  const db = memoryDatabase()
  const store = new AnalysisStore(db)
  addMessage(db, { id: 'bill-1', date: SENT, subject: 'Electricity', from: 'Power Co <bills@power.example>' })
  addMessage(db, { id: 'bill-2', date: SENT - DAY, subject: 'Water' })
  addMessage(db, { id: 'friend', date: SENT - 2 * DAY, subject: 'Dinner?', snippet: 'Are you free on Friday' })
  addMessage(db, { id: 'bare', date: SENT - 3 * DAY, subject: 'Notice' })
  addMessage(db, { id: 'unread', date: SENT - 4 * DAY, subject: 'Not analyzed yet' })
  addMessage(db, { id: 'listed', fetched: false })

  store.saveDone(ACCOUNT, 'bill-1', RUN, answers({
    summary: { type: 'text', text: 'חשבון חשמל לתשלום' },
    category: { type: 'choice', optionId: 'bill' },
    action: { type: 'choice', optionId: 'do' },
    deadline: { type: 'date', date: '2026-12-01' },
    amount: { type: 'money', amount: 412.5, currency: 'ILS' },
    importance: { type: 'choice', optionId: 'high' },
    urgent: { type: 'yesno', value: true }
  }))
  store.saveDone(ACCOUNT, 'bill-2', RUN, answers({
    category: { type: 'choice', optionId: 'bill' },
    action: { type: 'choice', optionId: 'do' },
    deadline: { type: 'date', date: '2026-12-20' },
    amount: { type: 'money', amount: 80, currency: 'ILS' }
  }))
  store.saveDone(ACCOUNT, 'friend', RUN, answers({ action: { type: 'choice', optionId: 'reply' } }))
  // Answered, with every answer "none": possible when no question must be answered.
  store.saveDone(ACCOUNT, 'bare', RUN, {})
  return new MailBrowser(db)
}

const ids = (browser: MailBrowser, filter: MailFilter): string[] =>
  browser.list(filter, null, 50, definition).items.map((item) => item.id)

test('a page lists downloaded mail newest first with its answers', () => {
  const browser = setup()
  const page = browser.list({}, null, 50, definition)
  assert.deepEqual(page.items.map((item) => item.id), ['bill-1', 'bill-2', 'friend', 'bare', 'unread'])
  assert.equal(page.items[0]?.answers?.amount?.type, 'money')
  // Answered with nothing to show is not the same as not answered yet.
  assert.deepEqual(page.items[3]?.answers, {})
  assert.equal(page.items[4]?.answers, null)
  assert.equal(browser.count({}), 5)
})

test('pages follow one another without gaps', () => {
  const browser = setup()
  const first = browser.list({}, null, 2, definition)
  assert.deepEqual(first.items.map((item) => item.id), ['bill-1', 'bill-2'])
  const second = browser.list({}, first.next, 2, definition)
  assert.deepEqual(second.items.map((item) => item.id), ['friend', 'bare'])
  assert.equal(browser.list({}, second.next, 2, definition).next, null)
})

test('answers can be filtered by, each kind in its own way', () => {
  const browser = setup()
  assert.deepEqual(ids(browser, { fields: { category: { anyOf: ['bill'] } } }), ['bill-1', 'bill-2'])
  assert.deepEqual(ids(browser, { fields: { action: { anyOf: ['reply', 'do'] } } }), ['bill-1', 'bill-2', 'friend'])
  assert.deepEqual(ids(browser, { fields: { deadline: { has: true } } }), ['bill-1', 'bill-2'])
  assert.deepEqual(ids(browser, { fields: { deadline: { has: false } } }), ['friend', 'bare', 'unread'])
  assert.deepEqual(ids(browser, { fields: { deadline: { from: '2026-12-10' } } }), ['bill-2'])
  assert.deepEqual(ids(browser, { fields: { deadline: { to: '2026-12-10' } } }), ['bill-1'])
  assert.deepEqual(ids(browser, { fields: { amount: { min: 100 } } }), ['bill-1'])
  assert.deepEqual(ids(browser, { fields: { amount: { max: 100 } } }), ['bill-2'])
  assert.deepEqual(ids(browser, { fields: { urgent: { is: true } } }), ['bill-1'])
  assert.deepEqual(ids(browser, { fields: { urgent: { is: false } } }), ['bill-2', 'friend'])
  // Conditions on several questions must all hold.
  assert.deepEqual(
    ids(browser, { fields: { category: { anyOf: ['bill'] }, amount: { max: 100 } } }),
    ['bill-2']
  )
})

test('the search box looks in the message and in free-text answers', () => {
  const browser = setup()
  assert.deepEqual(ids(browser, { text: 'חשמל' }), ['bill-1'])
  assert.deepEqual(ids(browser, { text: 'friday' }), ['friend'])
  assert.deepEqual(ids(browser, { text: '100%' }), [])
  assert.deepEqual(ids(browser, { from: 'power' }), ['bill-1'])
})

test('totals cover everything the filter matches', () => {
  const browser = setup()
  const totals = browser.totals({}, definition)
  assert.equal(totals.matching, 5)
  const plain = <T extends object>(rows: T[] | undefined): T[] => (rows ?? []).map((row) => ({ ...row }))
  assert.deepEqual(plain(totals.counts.find((c) => c.fieldId === 'category')?.values), [
    { value: 'bill', count: 2 },
    { value: 'personal', count: 1 }
  ])
  assert.deepEqual(plain(totals.counts.find((c) => c.fieldId === 'urgent')?.values), [
    { value: 'no', count: 2 },
    { value: 'yes', count: 1 }
  ])
  assert.equal(totals.sums.length, 1)
  assert.deepEqual(plain(totals.sums[0]?.sums), [{ currency: 'ILS', sum: 492.5, count: 2 }])
  assert.equal(browser.totals({ fields: { amount: { min: 100 } } }, definition).sums[0]?.sums[0]?.sum, 412.5)
})

test('a whole message comes with its answers', () => {
  const browser = setup()
  const message = browser.get(ACCOUNT, 'bill-1', definition)
  assert.equal(message?.bodyText, 'Hello.')
  assert.deepEqual(message?.answers?.deadline, { type: 'date', date: '2026-12-01' })
  assert.equal(browser.get(ACCOUNT, 'listed', definition), null)
})

test('a filter from the window keeps only what fits the questions asked', () => {
  const filter = toFilter(
    {
      text: '  hello  ',
      label: 'nonsense',
      after: '2026-13-99x',
      hasAttachment: 'yes',
      fields: {
        category: { anyOf: ['bill', 'made-up', 7], min: 3 },
        deadline: { has: true, from: '2026-12-01', to: 'soon', anyOf: ['bill'] },
        amount: { min: 10, max: 'lots' },
        urgent: { is: true, has: true },
        summary: { anyOf: ['x'] },
        gone: { anyOf: ['x'] },
        action: { anyOf: [] },
        importance: 'high'
      }
    },
    definition
  )
  assert.deepEqual(filter, {
    text: 'hello',
    from: undefined,
    label: undefined,
    after: undefined,
    before: undefined,
    hasAttachment: false,
    fields: {
      category: { anyOf: ['bill'] },
      deadline: { has: true, from: '2026-12-01' },
      amount: { min: 10 },
      urgent: { is: true }
    }
  })
  assert.equal(toFilter(null, definition).fields, undefined)
  // A question that was turned off cannot be filtered by any more.
  const off = structuredClone(definition)
  off.fields.find((field) => field.id === 'category')!.enabled = false
  assert.equal(toFilter({ fields: { category: { anyOf: ['bill'] } } }, off).fields, undefined)
})

test('the conversation reads one line per message, built from the questions', () => {
  const browser = setup()
  const items = browser.list({}, null, 50, definition).items
  const fields = definition.display.chat.map((id) => definition.fields.find((field) => field.id === id)!)
  assert.equal(
    describeRow(items[0]!, fields),
    '2026-11-20 | Power Co | category: bill, action: do, deadline: 2026-12-01, amount: 412.5 ILS, urgent: yes | Electricity - חשבון חשמל לתשלום'
  )
  // "none" is marked as nothing to see, so it is left out.
  assert.match(describeRow(items[2]!, fields), /\| category: personal, action: reply, urgent: no \| Dinner\?/)
  assert.equal(describeRow(items[4]!, fields), `${isoDay(SENT - 4 * DAY)} | Dana | Not analyzed yet`)

  const system = chatSystemPrompt(definition, DEFAULT_CHAT_SETTINGS)
  assert.ok(system.startsWith(DEFAULT_CHAT_SETTINGS.instructions))
  assert.ok(
    system.endsWith(
      'date | sender | what was noted about it (category, action, deadline, amount, urgent) | subject - summary'
    )
  )

  const prompt = buildChatPrompt({
    question: ' How much do I owe? ',
    history: [],
    items,
    totals: browser.totals({}, definition),
    open: browser.get(ACCOUNT, 'bill-1', definition),
    now: new Date(2026, 10, 21),
    definition,
    settings: { ...DEFAULT_CHAT_SETTINGS, rowsTokens: 900 }
  })
  assert.equal(prompt.question, 'How much do I owe?')
  assert.equal(prompt.rowsTokens, 900)
  assert.equal(prompt.rows.length, 5)
  assert.equal(
    prompt.facts,
    [
      'Today is Saturday, 2026-11-21.',
      'Totals by category: bill 2, personal 1.',
      'Totals by action: do 2, reply 1.',
      'Totals by urgent: no 2, yes 1.',
      'Totals of amount: 492.5 ILS in 2 messages.'
    ].join('\n')
  )
  assert.match(prompt.open ?? '', /^The message open on the screen:\nFrom: Power Co/)
})

function isoDay(time: number): string {
  const date = new Date(time)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
