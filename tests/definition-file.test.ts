import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { definitionFile, readDefinitionFile } from '../src/main/analysis/definition-file'
import { validateDefinition } from '../src/shared/schema'
import { defaultDefinition } from './helpers'

function withFile(content: string | Buffer, check: (path: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'inhouse-test-'))
  try {
    const path = join(dir, 'questions.json')
    writeFileSync(path, content)
    check(path)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('an exported file reads back as the same questions', () => {
  const definition = defaultDefinition()
  definition.fields[0]!.name = 'תקציר'
  const tidy = validateDefinition(definition)
  assert.ok(tidy.ok)
  withFile(definitionFile(tidy.definition), (path) => {
    assert.deepEqual(readDefinitionFile(path), { ok: true, definition: tidy.definition })
  })
})

test('a file that is not a set of questions is refused, with the reason', () => {
  withFile('not json', (path) => {
    assert.deepEqual(readDefinitionFile(path), { ok: false, message: 'That file is not valid JSON.', errors: [] })
  })
  withFile('{"name": "package"}', (path) => {
    assert.equal(readDefinitionFile(path).ok, false)
  })
  withFile(Buffer.alloc(2 * 1024 * 1024, 32), (path) => {
    const result = readDefinitionFile(path)
    assert.ok(!result.ok && result.message?.includes('too big'))
  })
  assert.equal(readDefinitionFile('/no/such/file.json').ok, false)
})

test('questions in a file are checked like any others, and nothing else in the file is kept', () => {
  const broken = defaultDefinition()
  broken.fields = []
  withFile(JSON.stringify({ kind: 'inhouse-questions', version: 1, definition: broken }), (path) => {
    const result = readDefinitionFile(path)
    assert.ok(!result.ok && result.errors.length > 0)
  })
  const extra = { ...defaultDefinition(), run: 'rm -rf /', fields: defaultDefinition().fields.map((f) => ({ ...f, onLoad: 'x' })) }
  withFile(JSON.stringify({ kind: 'inhouse-questions', version: 1, definition: extra }), (path) => {
    const result = readDefinitionFile(path)
    assert.ok(result.ok)
    assert.equal('run' in result.definition, false)
    assert.equal('onLoad' in result.definition.fields[0]!, false)
  })
})
