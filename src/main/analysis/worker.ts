import type {
  ChatModelResponse,
  ChatWrapper,
  LlamaContextSequence,
  LlamaGrammar
} from 'node-llama-cpp'
import { ANSWER_GRAMMAR, MAX_ANSWER_TOKENS } from './format'
import type { Prompt } from './prompt'
import type { EngineReply, EngineRequest } from './protocol'

// Runs in its own process (an Electron utility process), started by engine.ts.
// The model works here so that a crash in native code, or running out of
// memory, takes down this process and not the app.

/** Room for the instructions, the message and the answer. */
const CONTEXT_TOKENS = 4096
/** The message text is cut to this. Reading is what takes the model most of its time. */
const MAX_BODY_TOKENS = 600

interface Runtime {
  ask: (prompt: Prompt, signal: AbortSignal) => Promise<string>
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

  const { id, prompt } = data
  const controller = new AbortController()
  cancels.set(id, controller)
  queue = queue.then(async () => {
    try {
      if (!runtime) throw new Error('The model is not loaded.')
      controller.signal.throwIfAborted()
      const started = Date.now()
      const text = await runtime.ask(prompt, controller.signal)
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
  const grammar: LlamaGrammar = new LlamaGrammar(llama, { grammar: ANSWER_GRAMMAR })

  // Qwen and Gemma can write out their reasoning before answering. For a short
  // classification that is slow, and the reasoning would have to follow the
  // answer grammar, which it cannot. So it is turned off.
  let chatWrapper: ChatWrapper = resolveChatWrapper(model)
  if (chatWrapper instanceof QwenChatWrapper) {
    chatWrapper = new QwenChatWrapper({ variation: chatWrapper.variation, thoughts: 'discourage' })
  } else if (chatWrapper instanceof Gemma4ChatWrapper) {
    chatWrapper = new Gemma4ChatWrapper({ reasoning: false })
  }

  const fitBody = (body: string): string => {
    const tokens = model.tokenize(body)
    if (tokens.length <= MAX_BODY_TOKENS) return body
    return `${model.detokenize(tokens.slice(0, MAX_BODY_TOKENS))} […]`
  }

  return {
    async ask(prompt, signal) {
      // A fresh conversation per message: no message may colour the next one.
      const session = new LlamaChatSession({
        contextSequence: sequence,
        autoDisposeSequence: false,
        chatWrapper,
        systemPrompt: prompt.system
      })
      try {
        const { response } = await session.promptWithMeta(
          `${prompt.head}\n\n${fitBody(prompt.body)}`,
          { grammar, maxTokens: MAX_ANSWER_TOKENS, temperature: 0, signal }
        )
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
