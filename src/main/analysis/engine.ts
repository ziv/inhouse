import { utilityProcess, type UtilityProcess } from 'electron'
import type { ChatPrompt } from './chat'
import type { AnswerFormat } from './compile'
import type { Prompt } from './prompt'
import type { EngineReply, EngineRequest } from './protocol'
import { ModelCrashedError, ModelUnavailableError } from './queue'

interface Waiting {
  resolve: (reply: { text: string; ms: number }) => void
  reject: (err: Error) => void
  /** Present for a chat question, whose answer arrives in pieces. */
  stream?: ChatListener
}

export interface ChatListener {
  /** How many of the offered messages the model is reading. */
  scope: (included: number) => void
  text: (text: string) => void
}

/**
 * The model, running in a process of its own (see worker.ts). The process is
 * started on the first question and can be stopped to give its memory back.
 */
export class ModelEngine {
  private readonly workerPath: string
  private readonly modelPath: string
  private child: UtilityProcess | null = null
  /** Settles once the model is loaded; rejects if it cannot be. */
  private ready: Promise<void> | null = null
  private readonly waiting = new Map<number, Waiting>()
  private nextId = 1

  constructor(workerPath: string, modelPath: string) {
    this.workerPath = workerPath
    this.modelPath = modelPath
  }

  /** Asks the definition's questions about one message, holding the answer to `format`. */
  ask(
    prompt: Prompt,
    format: AnswerFormat,
    signal: AbortSignal
  ): Promise<{ text: string; ms: number }> {
    return this.request((id) => ({ type: 'ask', id, prompt, format }), signal)
  }

  /** Asks a free question about the mail; the answer is also delivered piece by piece. */
  chat(
    chat: ChatPrompt,
    signal: AbortSignal,
    listener: ChatListener
  ): Promise<{ text: string; ms: number }> {
    return this.request((id) => ({ type: 'chat', id, chat }), signal, listener)
  }

  private async request(
    build: (id: number) => EngineRequest,
    signal: AbortSignal,
    stream?: ChatListener
  ): Promise<{ text: string; ms: number }> {
    signal.throwIfAborted()
    await this.start()
    signal.throwIfAborted()
    const child = this.child
    if (!child) throw new ModelCrashedError()

    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        this.waiting.delete(id)
        this.post({ type: 'cancel', id })
        reject(signal.reason as Error)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      const done = (): void => signal.removeEventListener('abort', onAbort)
      this.waiting.set(id, {
        resolve: (reply) => (done(), resolve(reply)),
        reject: (err) => (done(), reject(err)),
        stream
      })
      child.postMessage(build(id))
    })
  }

  /** Ends the process and frees the model's memory. The next question starts it again. */
  stop(): void {
    const child = this.child
    this.child = null
    this.ready = null
    child?.kill()
    this.failAll(new ModelCrashedError('The model was stopped.'))
  }

  private start(): Promise<void> {
    if (this.ready) return this.ready

    const child = utilityProcess.fork(this.workerPath, [], { serviceName: 'Inhouse model' })
    this.child = child
    const ready = new Promise<void>((resolve, reject) => {
      child.on('message', (reply: EngineReply) => {
        if (reply.type === 'ready') resolve()
        else if (reply.type === 'load-failed') reject(new ModelUnavailableError(reply.error))
        else this.settle(reply)
      })
      child.on('exit', (code) => {
        // An exit this object asked for has already been dealt with.
        if (this.child !== child) return
        this.child = null
        this.ready = null
        reject(new ModelUnavailableError(`The model could not be started (exit code ${code}).`))
        this.failAll(new ModelCrashedError())
      })
    })
    // A model that cannot load leaves nothing worth keeping around.
    ready.catch(() => {
      if (this.child === child) this.stop()
    })
    this.ready = ready
    child.postMessage({ type: 'load', modelPath: this.modelPath } satisfies EngineRequest)
    return ready
  }

  private post(request: EngineRequest): void {
    this.child?.postMessage(request)
  }

  private settle(reply: Extract<EngineReply, { id: number }>): void {
    const waiting = this.waiting.get(reply.id)
    if (!waiting) return
    if (reply.type === 'chat-scope') return waiting.stream?.scope(reply.included)
    if (reply.type === 'chunk') return waiting.stream?.text(reply.text)
    this.waiting.delete(reply.id)
    if (reply.type === 'answer') waiting.resolve({ text: reply.text, ms: reply.ms })
    else waiting.reject(new Error(reply.error))
  }

  private failAll(err: Error): void {
    const all = [...this.waiting.values()]
    this.waiting.clear()
    for (const waiting of all) waiting.reject(err)
  }
}
