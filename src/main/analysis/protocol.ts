import type { ChatPrompt } from './chat'
import type { AnswerFormat } from './compile'
import type { Prompt } from './prompt'

// Messages between the main process and the process that runs the model.

export type EngineRequest =
  | { type: 'load'; modelPath: string }
  | { type: 'ask'; id: number; prompt: Prompt; format: AnswerFormat }
  | { type: 'chat'; id: number; chat: ChatPrompt }
  | { type: 'cancel'; id: number }

export type EngineReply =
  | { type: 'ready' }
  | { type: 'load-failed'; error: string }
  /** How many of the offered messages fitted into what the model reads. */
  | { type: 'chat-scope'; id: number; included: number }
  /** A piece of an answer to a chat question, as it is written. */
  | { type: 'chunk'; id: number; text: string }
  | { type: 'answer'; id: number; text: string; ms: number }
  | { type: 'failed'; id: number; error: string }
