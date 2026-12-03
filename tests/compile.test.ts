import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildGrammar, compileDefinition, fingerprintOf } from '../src/main/analysis/compile'
import type { MessageForAnalysis } from '../src/main/analysis/prompt'
import { DEFAULT_DEFINITION } from '../src/shared/default-definition'
import type { Definition, Field } from '../src/shared/schema'

const copy = (): Definition => structuredClone(DEFAULT_DEFINITION)
const SENT = Date.UTC(2026, 10, 20, 9)

const message = (over: Partial<MessageForAnalysis> = {}): MessageForAnalysis => ({
  accountId: 'a',
  id: 'm',
  internalDate: SENT,
  labelIds: ['INBOX'],
  subject: 'Invoice 12',
  from: 'Acme <billing@acme.example>',
  to: 'owner@example.com',
  cc: null,
  headers: [],
  bodyText: 'Please pay 40 USD by Friday.',
  bodyHtml: null,
  attachments: [],
  ...over
})

const ANSWER = [
  'summary: Acme asks for 40 USD by Friday.',
  'category: bill',
  'action: do',
  'deadline: 2026-11-27',
  'amount: 40 USD',
  'importance: high'
].join('\n')

test('the grammar holds the answer to one line per question, in order', () => {
  const grammar = compileDefinition(DEFAULT_DEFINITION).format.grammar
  const [root, ...rules] = grammar.split('\n')
  assert.equal(
    root,
    'root ::= "summary: " f0 "\\ncategory: " f1 "\\naction: " f2 "\\ndeadline: " f3 "\\namount: " f4 "\\nimportance: " f5'
  )
  assert.equal(rules[0], 'f0 ::= [^\\n\\r]{1,220}')
  assert.match(rules[1]!, /^f1 ::= "personal" \| "work" \| /)
  assert.equal(rules[3], 'f3 ::= "none" | [0-9]{4} "-" [0-9]{2} "-" [0-9]{2}')
  assert.equal(rules.length, 6)
})

test('names with quotes, backslashes and Hebrew are written safely into the grammar', () => {
  const fields: Field[] = [
    {
      id: 'k',
      type: 'choice',
      name: 'סוג "מיוחד"',
      question: 'q',
      enabled: true,
      options: [
        { id: 'a', name: 'חשבון ש"ח', hint: '', color: 'gray', quiet: false },
        { id: 'b', name: 'back\\slash', hint: '', color: 'gray', quiet: false }
      ]
    }
  ]
  const grammar = buildGrammar(fields)
  assert.equal(
    grammar,
    'root ::= "סוג \\"מיוחד\\": " f0\nf0 ::= "חשבון ש\\"ח" | "back\\\\slash"'
  )
  // Every double quote that is not an escape opens or closes a string: an even number.
  const bare = grammar.replace(/\\\\/g, '').replace(/\\"/g, '')
  assert.equal((bare.match(/"/g) ?? []).length % 2, 0)
})

test('a full answer is read by type', () => {
  const answers = compileDefinition(DEFAULT_DEFINITION).parse(ANSWER, SENT)
  assert.deepEqual(answers, {
    summary: { type: 'text', text: 'Acme asks for 40 USD by Friday.' },
    category: { type: 'choice', optionId: 'bill' },
    action: { type: 'choice', optionId: 'do' },
    deadline: { type: 'date', date: '2026-11-27' },
    amount: { type: 'money', amount: 40, currency: 'USD' },
    importance: { type: 'choice', optionId: 'high' }
  })
})

test('"none" leaves the field out', () => {
  const text = ANSWER.replace('2026-11-27', 'none').replace('amount: 40 USD', 'amount: none')
  const answers = compileDefinition(DEFAULT_DEFINITION).parse(text, SENT)
  assert.ok(answers)
  assert.equal('deadline' in answers, false)
  assert.equal('amount' in answers, false)
  assert.equal(Object.keys(answers).length, 4)
})

test('an answer that was cut short is unusable', () => {
  const compiled = compileDefinition(DEFAULT_DEFINITION)
  assert.equal(compiled.parse(ANSWER.split('\n').slice(0, 4).join('\n'), SENT), null)
  assert.equal(compiled.parse('', SENT), null)
  assert.equal(compiled.parse(ANSWER.replace('category: bill', 'category: invoice'), SENT), null)
})

test('free text that names another question does not confuse the reading', () => {
  const text = ANSWER.replace('Acme asks for 40 USD by Friday.', 'category: work, says the subject')
  const answers = compileDefinition(DEFAULT_DEFINITION).parse(text, SENT)
  assert.deepEqual(answers?.summary, { type: 'text', text: 'category: work, says the subject' })
  assert.deepEqual(answers?.category, { type: 'choice', optionId: 'bill' })
})

test('dates that cannot be right are dropped', () => {
  const compiled = compileDefinition(DEFAULT_DEFINITION)
  const withDate = (date: string) => compiled.parse(ANSWER.replace('2026-11-27', date), SENT)
  assert.equal('deadline' in withDate('2026-02-31')!, false, 'not a real day')
  assert.equal('deadline' in withDate('2026-11-10')!, false, 'before the message')
  assert.equal('deadline' in withDate('2031-01-01')!, false, 'years away')
  assert.equal('deadline' in withDate('2026-11-20')!, true, 'the day it was sent')

  const free = copy()
  ;(free.fields[3] as { notBeforeMessage: boolean }).notBeforeMessage = false
  const answers = compileDefinition(free).parse(ANSWER.replace('2026-11-27', '2020-01-05'), SENT)
  assert.deepEqual(answers?.deadline, { type: 'date', date: '2020-01-05' })
})

test('money: aliases are mapped and nonsense is dropped', () => {
  const compiled = compileDefinition(DEFAULT_DEFINITION)
  const withAmount = (amount: string) => compiled.parse(ANSWER.replace('amount: 40 USD', `amount: ${amount}`), SENT)
  assert.deepEqual(withAmount('120.50 NIS')?.amount, { type: 'money', amount: 120.5, currency: 'ILS' })
  assert.equal('amount' in withAmount('0 USD')!, false)
})

test('numbers and yes/no', () => {
  const definition: Definition = {
    ...copy(),
    fields: [
      { id: 'n', type: 'number', name: 'people', question: 'how many people', enabled: true },
      { id: 'y', type: 'yesno', name: 'urgent', question: 'is it urgent', enabled: true }
    ],
    display: { listSummary: null, listChips: [], tallies: [], chat: [] }
  }
  const compiled = compileDefinition(definition)
  assert.equal(compiled.format.grammar.split('\n')[2], 'f1 ::= "yes" | "no"')
  assert.deepEqual(compiled.parse('people: 12\nurgent: yes', null), {
    n: { type: 'number', value: 12 },
    y: { type: 'yesno', value: true }
  })
  assert.deepEqual(compiled.parse('people: none\nurgent: no', null), { y: { type: 'yesno', value: false } })
  assert.equal(compiled.parse('people: 3\nurgent: maybe', null), null)
})

test('the prompt about a message follows the input settings', () => {
  const starred = message({
    labelIds: ['INBOX', 'STARRED', 'CATEGORY_UPDATES'],
    headers: [{ name: 'List-Id', value: 'x' }],
    attachments: [{ filename: 'invoice.pdf' }]
  })
  const all = compileDefinition(DEFAULT_DEFINITION).buildPrompt(starred, 'owner@example.com')
  assert.match(all.head, /^Mailbox owner: owner@example.com\nSent: Friday, 2026-11-20\nCalendar: tomorrow 2026-11-21/)
  assert.match(all.head, /Notes: sent in bulk to a mailing list; Gmail filed it under Updates; starred by the owner; attached: invoice.pdf/)
  assert.match(all.head, /\nWrite the summary in English\.$/)
  assert.equal(all.body, 'Please pay 40 USD by Friday.')
  assert.equal(all.system, compileDefinition(DEFAULT_DEFINITION).system)

  const quiet = copy()
  quiet.input.hints = { bulk: false, gmailTab: false, starred: false, attachments: false }
  assert.doesNotMatch(compileDefinition(quiet).buildPrompt(starred, 'o@example.com').head, /Notes:/)
})

test('each free-text question is told which language to use', () => {
  const definition = copy()
  definition.fields.push({
    id: 't2',
    type: 'text',
    name: 'next step',
    question: 'what to do next',
    enabled: true,
    maxChars: 100,
    language: 'english'
  })
  const hebrew = message({ subject: 'חשבונית', bodyText: 'נא לשלם 40 ש"ח עד יום שישי. תודה רבה.' })
  const head = compileDefinition(definition).buildPrompt(hebrew, 'o@example.com').head
  assert.match(head, /Write the summary in Hebrew\.\nWrite the next step in English\.$/)
})

test('mail the owner wrote is skipped only while the setting says so', () => {
  const sent = message({ labelIds: ['SENT'] })
  assert.equal(compileDefinition(DEFAULT_DEFINITION).skipReason(sent), 'sent')
  assert.equal(compileDefinition(DEFAULT_DEFINITION).skipReason(message({ labelIds: ['SENT', 'INBOX'] })), null)
  const asked = copy()
  asked.input.skip.sent = false
  assert.equal(compileDefinition(asked).skipReason(sent), null)
})

test('the fingerprint follows what the model reads and nothing else', () => {
  const display = copy()
  display.display.listChips = []
  assert.equal(fingerprintOf(display), fingerprintOf(DEFAULT_DEFINITION))

  const wording = copy()
  wording.fields[0]!.question += ' Short.'
  assert.notEqual(fingerprintOf(wording), fingerprintOf(DEFAULT_DEFINITION))
  assert.match(fingerprintOf(wording), /^[0-9a-f]{32}$/)
})
