import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answersKey, modelOfKey, settle } from '../src/main/analysis/belonging'
import { fingerprintOf } from '../src/main/analysis/compile'
import type { ChoiceField, Definition, TextField } from '../src/shared/schema'
import { defaultDefinition } from './helpers'

// One test per row of the spec's "what deletes the answers" table.

const MODEL = 'qwen3.5-9b'
const base = defaultDefinition()
const stored = answersKey(fingerprintOf(base), MODEL)

/** What happens to the stored answers when `change` is made to the definition. */
function after(change: (definition: Definition) => void, model: string | null = MODEL): string {
  const next = defaultDefinition()
  change(next)
  return settle(stored, fingerprintOf(next), model).action
}

const choice = (definition: Definition, id: string): ChoiceField =>
  definition.fields.find((field) => field.id === id) as ChoiceField

test('nothing changed: answers are kept', () => {
  assert.equal(after(() => {}), 'keep')
})

test('the instructions changed: all answers are deleted', () => {
  assert.equal(after((d) => (d.instructions += ' Be strict.')), 'delete')
})

test('a question was reworded: deleted', () => {
  assert.equal(after((d) => (d.fields[0]!.question += ' Keep it short.')), 'delete')
})

test('a field was renamed: deleted', () => {
  assert.equal(after((d) => (d.fields[1]!.name = 'kind')), 'delete')
})

test('an option was added, removed, renamed or re-explained: deleted', () => {
  assert.equal(
    after((d) =>
      choice(d, 'category').options.push({ id: 'x', name: 'legal', hint: '', color: 'gray', quiet: false })
    ),
    'delete'
  )
  assert.equal(after((d) => choice(d, 'category').options.pop()), 'delete')
  assert.equal(after((d) => (choice(d, 'action').options[0]!.name = 'answer')), 'delete')
  assert.equal(after((d) => (choice(d, 'action').options[0]!.hint = 'someone waits')), 'delete')
})

test('the order of the questions changed: deleted', () => {
  assert.equal(after((d) => d.fields.reverse()), 'delete')
})

test('a question was turned off, or a new one turned on: deleted', () => {
  assert.equal(after((d) => (d.fields[4]!.enabled = false)), 'delete')
  assert.equal(
    after((d) => d.fields.push({ id: 'n', type: 'yesno', name: 'urgent', question: 'is it urgent', enabled: true })),
    'delete'
  )
})

test('what the model reads of a message changed: deleted', () => {
  assert.equal(after((d) => (d.input.bodyTokens = 900)), 'delete')
  assert.equal(after((d) => (d.input.hints.bulk = false)), 'delete')
  assert.equal(after((d) => (d.input.skip.sent = false)), 'delete')
})

test('the length or language of a free-text answer changed: deleted', () => {
  assert.equal(after((d) => ((d.fields[0] as TextField).maxChars = 120)), 'delete')
  assert.equal(after((d) => ((d.fields[0] as TextField).language = 'english')), 'delete')
})

test('only how answers are shown changed: kept', () => {
  assert.equal(after((d) => (d.display.listChips = ['importance'])), 'keep')
  assert.equal(after((d) => (d.display.tallies = ['action', 'category'])), 'keep')
  assert.equal(after((d) => (d.display.chat = [])), 'keep')
  assert.equal(after((d) => (d.display.listSummary = null)), 'keep')
  assert.equal(after((d) => (choice(d, 'category').options[0]!.color = 'red')), 'keep')
  assert.equal(after((d) => (choice(d, 'category').options[0]!.quiet = true)), 'keep')
})

test('a question that is off was added or edited: kept', () => {
  const off = (d: Definition): void => {
    d.fields.push({ id: 'n', type: 'number', name: 'pages', question: 'how many pages', enabled: false })
  }
  assert.equal(after(off), 'keep')
  assert.equal(
    after((d) => {
      off(d)
      d.fields.at(-1)!.question = 'the number of pages attached'
    }),
    'keep'
  )
})

test('another model is in use: deleted', () => {
  assert.equal(after(() => {}, 'gemma-4-e4b'), 'delete')
})

test('the model file is gone: kept, until a different model is installed', () => {
  const none = settle(stored, fingerprintOf(base), null)
  assert.deepEqual(none, { key: stored, action: 'keep' })
  assert.equal(settle(none.key, fingerprintOf(base), MODEL).action, 'keep')
  assert.equal(settle(none.key, fingerprintOf(base), 'gemma-4-e4b').action, 'delete')
  // The questions can still change meanwhile, and that still deletes.
  assert.equal(after((d) => (d.instructions = 'Sort this.'), null), 'delete')
})

test('answers from before questions could be edited are adopted, not deleted', () => {
  const first = settle(null, fingerprintOf(base), MODEL)
  assert.deepEqual(first, { key: stored, action: 'adopt' })
})

test('a first model, installed after the app first ran, is adopted', () => {
  const fresh = settle(null, fingerprintOf(base), null)
  assert.equal(fresh.action, 'adopt')
  assert.equal(modelOfKey(fresh.key), null)
  const withModel = settle(fresh.key, fingerprintOf(base), MODEL)
  assert.deepEqual(withModel, { key: stored, action: 'adopt' })
})
