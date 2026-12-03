import type {
  ChatHistoryItem,
  ChatModelResponse,
  ChatWrapper,
  LlamaContextSequence,
  LlamaGrammar
} from 'node-llama-cpp'
import type { ChatPrompt } from './chat'
import type { AnswerFormat } from './compile'
import type { Prompt } from './prompt'
import type { EngineReply, EngineRequest } from './protocol'

// Runs in its own process (an Electron utility process), started by engine.ts.
// The model works here so that a crash in native code, or running out of
// memory, takes down this process and not the app.

/** Room for the instructions, what is being read and the answer. */
const CONTEXT_TOKENS = 8192
/** Left free in the context for what the chat format itself adds around the text. */
const CONTEXT_MARGIN = 200
const TURN_OVERHEAD = 8

/** Grammars are built once per definition; a few are kept for when a draft is being tried. */
const MAX_GRAMMARS = 4

interface Runtime {
  ask: (prompt: Prompt, format: AnswerFormat, signal: AbortSignal) => Promise<string>
  chat: (
    chat: ChatPrompt,
    signal: AbortSignal,
    on: { scope: (included: number) => void; text: (text: string) => void }
  ) => Promise<string>
}

const port = process.parentPort
const send = (reply: EngineReply): void => port.postMessage(reply)

let runtime: Runtime | null = null
/** Requests are answered one at a time, in the order they arrive. */
let queue: Promise<void> = Promise.resolve()
const cancels = new Map<number, AbortController>()

port.on('message', ({ data }: { data: EngineRequest }) => {
  if (data.type === 'cancel') {
    cancels.get(data.id)?.abort()
    return
  }
  if (data.type === 'load') {
    queue = queue.then(async () => {
      try {
        runtime = await load(data.modelPath)
        send({ type: 'ready' })
      } catch (err) {
        send({ type: 'load-failed', error: describe(err) })
      }
    })
    return
  }

  const { id } = data
  const controller = new AbortController()
  cancels.set(id, controller)
  queue = queue.then(async () => {
    try {
      if (!runtime) throw new Error('The model is not loaded.')
      controller.signal.throwIfAborted()
      const started = Date.now()
      const text =
        data.type === 'ask'
          ? await runtime.ask(data.prompt, data.format, controller.signal)
          : await runtime.chat(data.chat, controller.signal, {
              scope: (included) => send({ type: 'chat-scope', id, included }),
              text: (chunk) => send({ type: 'chunk', id, text: chunk })
            })
      send({ type: 'answer', id, text, ms: Date.now() - started })
    } catch (err) {
      send({ type: 'failed', id, error: describe(err) })
    } finally {
      cancels.delete(id)
    }
  })
})

async function load(modelPath: string): Promise<Runtime> {
  // node-llama-cpp is an ES module, and this file is built as CommonJS.
  const {
    getLlama,
    Gemma4ChatWrapper,
    LlamaChatSession,
    LlamaGrammar,
    QwenChatWrapper,
    resolveChatWrapper
  } = await import('node-llama-cpp')

  // Only the binaries that ship with the package; never compile on the user's machine.
  const llama = await getLlama({ build: 'never' })
  const model = await llama.loadModel({ modelPath })
  const context = await model.createContext({ contextSize: CONTEXT_TOKENS })
  const sequence: LlamaContextSequence = context.getSequence()

  // Building a grammar takes a moment, and the same one serves every message
  // of a definition.
  const grammars = new Map<string, LlamaGrammar>()
  const grammarFor = (text: string): LlamaGrammar => {
    let grammar = grammars.get(text)
    if (!grammar) {
      if (grammars.size >= MAX_GRAMMARS) grammars.delete(grammars.keys().next().value!)
      grammar = new LlamaGrammar(llama, { grammar: text })
      grammars.set(text, grammar)
    }
    return grammar
  }

  // Qwen and Gemma can write out their reasoning before answering. For a short
  // classification that is slow, and the reasoning would have to follow the
  // answer grammar, which it cannot. So it is turned off.
  let chatWrapper: ChatWrapper = resolveChatWrapper(model)
  if (chatWrapper instanceof QwenChatWrapper) {
    chatWrapper = new QwenChatWrapper({ variation: chatWrapper.variation, thoughts: 'discourage' })
  } else if (chatWrapper instanceof Gemma4ChatWrapper) {
    chatWrapper = new Gemma4ChatWrapper({ reasoning: false })
  }

  const fit = (text: string, maxTokens: number): string => {
    const tokens = model.tokenize(text)
    if (tokens.length <= maxTokens) return text
    return `${model.detokenize(tokens.slice(0, maxTokens))} […]`
  }

  return {
    async ask(prompt, format, signal) {
      // A fresh conversation per message: no message may colour the next one.
      const session = new LlamaChatSession({
        contextSequence: sequence,
        autoDisposeSequence: false,
        chatWrapper,
        systemPrompt: prompt.system
      })
      try {
        const { response } = await session.promptWithMeta(
          `${prompt.head}\n\n${fit(prompt.body, format.bodyTokens)}`,
          {
            grammar: grammarFor(format.grammar),
            maxTokens: format.maxTokens,
            temperature: 0,
            signal
          }
        )
        return answerText(response)
      } finally {
        session.dispose()
      }
    },

    async chat(chat, signal, on) {
      // As many of the newest messages as the reading budget allows.
      const rows: string[] = []
      let used = 0
      for (const row of chat.rows) {
        const cost = model.tokenize(row).length + 1
        if (used + cost > chat.rowsTokens) break
        rows.push(row)
        used += cost
      }
      on.scope(rows.length)

      const shown =
        rows.length === chat.matching
          ? `All ${chat.matching} messages on the screen:`
          : `${chat.matching} messages are on the screen. These are the newest ${rows.length}:`
      const parts = [chat.facts, rows.length > 0 ? `${shown}\n${rows.join('\n')}` : 'No messages are on the screen.']
      if (chat.open) parts.push(fit(chat.open, chat.openTokens))
      parts.push(`Question: ${chat.question}`)
      const prompt = parts.join('\n\n')

      const session = new LlamaChatSession({
        contextSequence: sequence,
        autoDisposeSequence: false,
        chatWrapper,
        systemPrompt: chat.system
      })
      try {
        // Earlier turns go in as plain conversation; the mail is only attached to
        // the new question. Only as many of the latest turns as there is room for.
        const count = (text: string): number => model.tokenize(text).length
        let room =
          CONTEXT_TOKENS - CONTEXT_MARGIN - count(chat.system) - count(prompt) - chat.answerTokens
        const history: typeof chat.history = []
        for (const turn of [...chat.history].reverse()) {
          room -= count(turn.text) + TURN_OVERHEAD
          if (room < 0) break
          history.unshift(turn)
        }
        session.setChatHistory([
          ...session.getChatHistory(),
          ...history.map(
            (turn): ChatHistoryItem =>
              turn.role === 'user'
                ? { type: 'user', text: turn.text }
                : { type: 'model', response: [turn.text] }
          )
        ])
        const { response } = await session.promptWithMeta(prompt, {
          maxTokens: chat.answerTokens,
          temperature: 0.2,
          signal,
          onTextChunk: on.text
        })
        return answerText(response)
      } finally {
        session.dispose()
      }
    }
  }
}

/**
 * The answer as text. A model that reasons before answering may put the
 * constrained answer inside its reasoning segment, so those are included.
 */
function answerText(response: ChatModelResponse['response']): string {
  return response
    .map((part) => (typeof part === 'string' ? part : part.type === 'segment' ? part.text : ''))
    .join('')
    .trim()
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
