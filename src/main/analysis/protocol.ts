import type { Prompt } from './prompt'

// Messages between the main process and the process that runs the model.

export type EngineRequest =
  | { type: 'load'; modelPath: string }
  | { type: 'ask'; id: number; prompt: Prompt }
  | { type: 'cancel'; id: number }

export type EngineReply =
  | { type: 'ready' }
  | { type: 'load-failed'; error: string }
  | { type: 'answer'; id: number; text: string; ms: number }
  | { type: 'failed'; id: number; error: string }
