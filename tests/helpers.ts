import { DatabaseSync } from 'node:sqlite'
import type { MessageForAnalysis } from '../src/main/analysis/prompt'
import { openDatabase, type Database } from '../src/main/db/database'
import { DEFAULT_DEFINITION } from '../src/shared/default-definition'
import type { Definition } from '../src/shared/schema'

export const ACCOUNT = 'acc'
export const SENT = Date.UTC(2026, 10, 20, 9)

export const defaultDefinition = (): Definition => structuredClone(DEFAULT_DEFINITION)

/** A fresh database in memory, at the newest schema. */
export const memoryDatabase = (): Database => openDatabase(':memory:')

export interface TestMessage {
  id: string
  accountId?: string
  /** Epoch ms. */
  date?: number
  labels?: string[]
  subject?: string
  from?: string
  body?: string
  snippet?: string
  attachments?: { filename: string }[]
  /** False for a message that is listed but whose content was not downloaded yet. */
  fetched?: boolean
}

export function addMessage(db: Database | DatabaseSync, message: TestMessage): void {
  const fetched = message.fetched !== false
  db.prepare(
    `INSERT INTO messages
       (account_id, id, thread_id, fetched_at, internal_date, label_ids, snippet, subject,
        from_header, to_header, headers, body_text, attachments)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    message.accountId ?? ACCOUNT,
    message.id,
    `t-${message.id}`,
    fetched ? 1 : null,
    fetched ? (message.date ?? SENT) : null,
    JSON.stringify(message.labels ?? ['INBOX']),
    message.snippet ?? '',
    message.subject ?? `Subject of ${message.id}`,
    message.from ?? 'Dana <dana@example.com>',
    'owner@example.com',
    '[]',
    message.body ?? 'Hello.',
    JSON.stringify(message.attachments ?? [])
  )
}

export const forAnalysis = (over: Partial<MessageForAnalysis> = {}): MessageForAnalysis => ({
  accountId: ACCOUNT,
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

/** What a model would write for the built-in questions. */
export const DEFAULT_ANSWER = [
  'summary: Acme asks for 40 USD by Friday.',
  'category: bill',
  'action: do',
  'deadline: 2026-11-27',
  'amount: 40 USD',
  'importance: high'
].join('\n')
