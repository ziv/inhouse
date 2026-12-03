import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_DEFINITION } from '../src/shared/default-definition'
import {
  assemblePrompt,
  changesAnswers,
  estimateCost,
  LIMITS,
  validateDefinition,
  type ChoiceField,
  type Definition
} from '../src/shared/schema'

const copy = (): Definition => structuredClone(DEFAULT_DEFINITION)
const choice = (definition: Definition, id: string): ChoiceField =>
  definition.fields.find((field) => field.id === id) as ChoiceField

test('the default definition is valid and comes back unchanged', () => {
  const result = validateDefinition(DEFAULT_DEFINITION)
  assert.ok(result.ok)
  assert.deepEqual(result.definition, DEFAULT_DEFINITION)
})

test('the assembled prompt lists every question that is on, with its values', () => {
  const prompt = assemblePrompt(DEFAULT_DEFINITION)
  assert.match(prompt, /^You sort one email/)
  assert.match(prompt, /\nsummary: one short sentence/)
  assert.match(prompt, /\ncategory: one of\n {2}personal - from a person/)
  assert.match(prompt, /\ndeadline: .* Answer with a date as YYYY-MM-DD, or none\./)
  assert.match(prompt, /\namount: .* three-letter currency code/)

  const off = copy()
  off.fields[1]!.enabled = false
  assert.doesNotMatch(assemblePrompt(off), /\ncategory:/)
})

test('unknown keys are dropped and text is tidied', () => {
  const raw = copy() as unknown as Record<string, unknown>
  raw.extra = 'x'
  ;(raw.fields as Record<string, unknown>[])[0]!.name = '  summary \n'
  const result = validateDefinition(raw)
  assert.ok(result.ok)
  assert.equal(result.definition.fields[0]!.name, 'summary')
  assert.equal('extra' in result.definition, false)
})

test('display settings only keep fields that exist and fit', () => {
  const raw = copy()
  raw.display = {
    listSummary: 'category',
    listChips: ['summary', 'category', 'category', 'gone'],
    tallies: ['deadline', 'action'],
    chat: ['summary', 'nope']
  }
  const result = validateDefinition(raw)
  assert.ok(result.ok)
  assert.deepEqual(result.definition.display, {
    listSummary: null,
    listChips: ['category'],
    tallies: ['action'],
    chat: ['summary']
  })
})

test('what cannot be asked is refused, with a reason', () => {
  const cases: [string, (definition: Definition) => void, RegExp][] = [
    ['no instructions', (d) => void (d.instructions = '  '), /instructions are empty/],
    ['colon in a name', (d) => void (d.fields[0]!.name = 'sum:mary'), /cannot contain a colon/],
    ['empty name', (d) => void (d.fields[0]!.name = ''), /has no name/],
    ['two fields with one name', (d) => void (d.fields[1]!.name = 'Summary'), /Two questions are named/],
    ['one value', (d) => void (choice(d, 'action').options.length = 1), /needs at least 2 values/],
    [
      'two values with one name',
      (d) => void (choice(d, 'action').options[1]!.name = 'REPLY'),
      /two values are named/
    ],
    ['everything off', (d) => d.fields.forEach((f) => (f.enabled = false)), /At least one question/],
    ['too little text', (d) => void (d.input.bodyTokens = 10), /between 200 and 1500/],
    [
      'too long altogether',
      (d) =>
        d.fields.forEach((field) => {
          if (field.type === 'choice') field.options.forEach((o) => (o.hint = 'x'.repeat(LIMITS.hintChars)))
        }),
      /longer than 6000 characters/
    ]
  ]
  for (const [name, change, reason] of cases) {
    const definition = copy()
    change(definition)
    const result = validateDefinition(definition)
    assert.equal(result.ok, false, name)
    if (!result.ok) assert.match(result.errors.map((e) => e.message).join('\n'), reason, name)
  }
})

test('too many questions on at once is refused', () => {
  const definition = copy()
  for (let i = 0; i < 12; i++) {
    definition.fields.push({ id: `extra${i}`, type: 'yesno', name: `extra ${i}`, question: 'is it', enabled: true })
  }
  const result = validateDefinition(definition)
  assert.equal(result.ok, false)
})

test('a line break in a name cannot reach the answer format', () => {
  const definition = copy()
  definition.fields[0]!.name = 'sum\nmary'
  choice(definition, 'action').options[0]!.name = 're\r\nply'
  const result = validateDefinition(definition)
  assert.ok(result.ok)
  assert.equal(result.definition.fields[0]!.name, 'sum mary')
  assert.equal(choice(result.definition, 'action').options[0]!.name, 're ply')
})

test('only what the model reads decides whether answers survive', () => {
  const same: ((definition: Definition) => void)[] = [
    (d) => void (choice(d, 'category').options[0]!.color = 'red'),
    (d) => void (choice(d, 'action').options[0]!.quiet = true),
    (d) => void (d.display.listChips = ['importance']),
    (d) => void (d.display.tallies = [])
  ]
  for (const change of same) {
    const next = copy()
    change(next)
    assert.equal(changesAnswers(DEFAULT_DEFINITION, next), false)
  }

  const different: ((definition: Definition) => void)[] = [
    (d) => void (d.instructions += ' Be strict.'),
    (d) => void (d.input.bodyTokens = 800),
    (d) => void (d.input.hints.starred = false),
    (d) => void (d.input.skip.sent = false),
    (d) => void (d.fields[0]!.question += ' Short.'),
    (d) => void (d.fields[0]!.name = 'gist'),
    (d) => void (d.fields[3]!.enabled = false),
    (d) => void d.fields.reverse(),
    (d) => void (choice(d, 'category').options[0]!.name = 'private'),
    (d) => void (choice(d, 'category').options[0]!.hint = 'from family'),
    (d) => void choice(d, 'category').options.reverse(),
    (d) => void choice(d, 'category').options.pop(),
    (d) => void d.fields.push({ id: 'n', type: 'yesno', name: 'urgent', question: 'is it urgent', enabled: true })
  ]
  for (const change of different) {
    const next = copy()
    change(next)
    assert.equal(changesAnswers(DEFAULT_DEFINITION, next), true)
  }
})

test('a question that is off can be edited freely', () => {
  const current = copy()
  current.fields[3]!.enabled = false
  const next = structuredClone(current)
  next.fields[3]!.question = 'something else entirely'
  next.fields[3]!.name = 'due'
  assert.equal(changesAnswers(current, next), false)
})

test('more questions cost more', () => {
  const small = copy()
  small.fields = small.fields.slice(0, 2)
  const before = estimateCost(small)
  const after = estimateCost(DEFAULT_DEFINITION)
  assert.ok(after.readTokens > before.readTokens)
  assert.ok(after.maxWriteTokens > before.maxWriteTokens)
  assert.ok(after.maxWriteTokens >= 250, 'room for a full summary in Hebrew')
})
