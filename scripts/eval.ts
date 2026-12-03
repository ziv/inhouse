// Runs the real model over the made-up sample mail, once with the instructions
// that used to be written by hand and once with the ones generated from the
// built-in definition, and prints the answers side by side.
//
//   npm run eval                      the model Inhouse has in use on this Mac
//   npm run eval -- /path/model.gguf  another model file
//
// Nothing is stored and nothing leaves the computer. Takes a few minutes.

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { compileDefinition } from '../src/main/analysis/compile'
import { findCatalogModel } from '../src/main/models/catalog'
import { DEFAULT_DEFINITION } from '../src/shared/default-definition'
import { answerText, type Answers } from '../src/shared/schema'
import { LEGACY_GRAMMAR, LEGACY_MAX_TOKENS, LEGACY_SYSTEM_PROMPT } from '../tests/fixtures/legacy'
import { OWNER, SAMPLE_MAIL } from '../tests/fixtures/mail'

function modelFile(): string {
  const given = process.argv[2]
  if (given) return given
  const dir = join(homedir(), 'Library', 'Application Support', 'inhouse', 'models')
  try {
    const { id } = JSON.parse(readFileSync(join(dir, 'active.json'), 'utf8')) as { id: string }
    const model = findCatalogModel(id)
    if (model && existsSync(join(dir, model.file))) return join(dir, model.file)
  } catch {
    // Falls through to the message below.
  }
  console.error('No model found. Pass the path of a .gguf file: npm run eval -- /path/to/model.gguf')
  process.exit(1)
}

const compiled = compileDefinition(structuredClone(DEFAULT_DEFINITION))
const fields = compiled.definition.fields
const COMPARED = ['category', 'action', 'deadline', 'amount', 'importance']

const { getLlama, Gemma4ChatWrapper, LlamaChatSession, LlamaGrammar, QwenChatWrapper, resolveChatWrapper } =
  await import('node-llama-cpp')

const path = modelFile()
console.log(`Model: ${path}\n`)
const llama = await getLlama({ build: 'never' })
const model = await llama.loadModel({ modelPath: path })
const context = await model.createContext({ contextSize: 8192 })
const sequence = context.getSequence()

// The same set-up as the app's model process (src/main/analysis/worker.ts).
let chatWrapper = resolveChatWrapper(model)
if (chatWrapper instanceof QwenChatWrapper) {
  chatWrapper = new QwenChatWrapper({ variation: chatWrapper.variation, thoughts: 'discourage' })
} else if (chatWrapper instanceof Gemma4ChatWrapper) {
  chatWrapper = new Gemma4ChatWrapper({ reasoning: false })
}

const fit = (text: string, maxTokens: number): string => {
  const tokens = model.tokenize(text)
  return tokens.length <= maxTokens ? text : `${model.detokenize(tokens.slice(0, maxTokens))} […]`
}

async function ask(
  system: string,
  user: string,
  grammar: InstanceType<typeof LlamaGrammar>,
  maxTokens: number
): Promise<{ text: string; seconds: number }> {
  const session = new LlamaChatSession({
    contextSequence: sequence,
    autoDisposeSequence: false,
    chatWrapper,
    systemPrompt: system
  })
  const started = Date.now()
  try {
    const { response } = await session.promptWithMeta(user, { grammar, maxTokens, temperature: 0 })
    const text = response
      .map((part) => (typeof part === 'string' ? part : part.type === 'segment' ? part.text : ''))
      .join('')
      .trim()
    return { text, seconds: (Date.now() - started) / 1000 }
  } finally {
    session.dispose()
  }
}

const legacyGrammar = new LlamaGrammar(llama, { grammar: LEGACY_GRAMMAR })
const generatedGrammar = new LlamaGrammar(llama, { grammar: compiled.format.grammar })

const shown = (answers: Answers | null, id: string): string => {
  if (!answers) return '(unreadable)'
  const field = fields.find((candidate) => candidate.id === id)!
  const answer = answers[id]
  return answer ? answerText(field, answer) : 'none'
}

let same = 0
let compared = 0
const right = { legacy: 0, generated: 0, of: 0 }
const seconds = { legacy: 0, generated: 0 }
const differences: string[] = []

for (const { message, expect } of SAMPLE_MAIL) {
  const prompt = compiled.buildPrompt(message, OWNER)
  const user = `${prompt.head}\n\n${fit(prompt.body, compiled.format.bodyTokens)}`

  const before = await ask(LEGACY_SYSTEM_PROMPT, user, legacyGrammar, LEGACY_MAX_TOKENS)
  const after = await ask(prompt.system, user, generatedGrammar, compiled.format.maxTokens)
  const legacy = compiled.parse(before.text, message.internalDate)
  const generated = compiled.parse(after.text, message.internalDate)
  seconds.legacy += before.seconds
  seconds.generated += after.seconds

  console.log(`${message.id}  (${before.seconds.toFixed(1)} s / ${after.seconds.toFixed(1)} s)`)
  console.log(`  by hand:   ${shown(legacy, 'summary')}`)
  console.log(`  generated: ${shown(generated, 'summary')}`)
  for (const id of COMPARED) {
    const a = shown(legacy, id)
    const b = shown(generated, id)
    compared++
    if (a === b) same++
    else differences.push(`${message.id}: ${id} was "${a}", is "${b}"`)
    const wanted = (expect as Record<string, string | undefined>)[id]
    let mark = ''
    if (id !== 'importance' && (wanted !== undefined || id === 'deadline' || id === 'amount')) {
      const target = wanted ?? 'none'
      right.of++
      if (a === target) right.legacy++
      if (b === target) right.generated++
      mark = `   expected ${target}`
    }
    console.log(`  ${id.padEnd(10)} ${a.padEnd(16)} ${a === b ? '=' : '≠'} ${b.padEnd(16)}${mark}`)
  }
  console.log()
}

const count = SAMPLE_MAIL.length
console.log(`Same answer from both: ${same} of ${compared} (${((same / compared) * 100).toFixed(0)}%)`)
console.log(`Matching what a careful reader would say: by hand ${right.legacy}, generated ${right.generated}, of ${right.of}`)
console.log(
  `Seconds a message: by hand ${(seconds.legacy / count).toFixed(1)}, generated ${(seconds.generated / count).toFixed(1)}`
)
if (differences.length > 0) console.log(`\nDifferences:\n  ${differences.join('\n  ')}`)

await context.dispose()
await model.dispose()
await llama.dispose()
