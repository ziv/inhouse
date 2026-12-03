import { ipcMain, type WebContents } from 'electron'
import {
  type ChatEvent,
  type ChatTurn,
  type MailCursor,
  type MailDetail,
  type MailPage
} from '../../shared/mail'
import { IPC } from '../../shared/types'
import { buildChatPrompt } from '../analysis/chat'
import { holdModel } from '../analysis/model'
import { currentDefinition, store as analysisStore } from '../analysis/runner'
import { appDatabase } from '../db/app'
import { MailBrowser } from './browse'
import { toFilter } from './filter'

const PAGE_SIZE = 50
/** Messages offered to the model for a question; it reads as many of the newest as fit. */
const CHAT_CANDIDATES = 150
const MAX_QUESTION_CHARS = 2000

let mailBrowser: MailBrowser | null = null

function browser(): MailBrowser {
  mailBrowser ??= new MailBrowser(appDatabase())
  return mailBrowser
}

/** Questions being answered, by id. Aborting one stops its answer. */
const asking = new Map<number, AbortController>()
let nextChatId = 1

export function registerBrowseIpcHandlers(): void {
  ipcMain.handle(IPC.listMail, (_event, filter: unknown, cursor: unknown): MailPage =>
    browser().list(toFilter(filter, currentDefinition()), toCursor(cursor), PAGE_SIZE, currentDefinition())
  )

  ipcMain.handle(IPC.countMail, (_event, filter: unknown): number =>
    browser().count(toFilter(filter, currentDefinition()))
  )

  ipcMain.handle(IPC.getMail, (_event, accountId: unknown, id: unknown): MailDetail | null =>
    typeof accountId === 'string' && typeof id === 'string'
      ? browser().get(accountId, id, currentDefinition())
      : null
  )

  ipcMain.handle(IPC.askMail, (event, request: unknown): number => {
    const id = nextChatId++
    // Started after this returns, so the window knows the id before any of the answer arrives.
    setImmediate(() => void answer(id, event.sender, request))
    return id
  })

  ipcMain.handle(IPC.cancelChat, (_event, id: unknown): void => {
    if (typeof id === 'number') asking.get(id)?.abort()
  })
}

async function answer(id: number, target: WebContents, raw: unknown): Promise<void> {
  const send = (event: ChatEvent): void => {
    if (!target.isDestroyed()) target.send(IPC.chatEvent, event)
  }
  const controller = new AbortController()
  asking.set(id, controller)
  const model = holdModel()
  try {
    const request = (raw ?? {}) as Record<string, unknown>
    const question = typeof request.question === 'string' ? request.question.trim() : ''
    if (!question) throw new Error('There is no question.')
    if (!model) throw new Error('No model is installed.')

    const definition = currentDefinition()
    const filter = toFilter(request.filter, definition)
    const open = request.open as { accountId?: unknown; id?: unknown } | null | undefined
    const totals = browser().totals(filter, definition)
    const prompt = buildChatPrompt({
      question: question.slice(0, MAX_QUESTION_CHARS),
      history: toHistory(request.history),
      items: browser().list(filter, null, CHAT_CANDIDATES, definition).items,
      totals,
      open:
        open && typeof open.accountId === 'string' && typeof open.id === 'string'
          ? browser().get(open.accountId, open.id, definition)
          : null,
      now: new Date(),
      definition,
      settings: analysisStore().loadChatSettings()
    })

    await model.engine.chat(prompt, controller.signal, {
      scope: (included) => send({ id, type: 'scope', matching: totals.matching, included }),
      text: (text) => send({ id, type: 'text', text })
    })
    send({ id, type: 'done' })
  } catch (err) {
    // Stopping an answer is not a failure; what was written so far stands.
    if (controller.signal.aborted) send({ id, type: 'done' })
    else send({ id, type: 'error', message: err instanceof Error ? err.message : 'Failed.' })
  } finally {
    asking.delete(id)
    model?.release()
  }
}

// ---- nothing from the window is trusted to have the right shape

function toCursor(raw: unknown): MailCursor | null {
  const input = raw as Partial<MailCursor> | null | undefined
  return input && Number.isFinite(input.receivedAt) && Number.isFinite(input.row)
    ? { receivedAt: Number(input.receivedAt), row: Number(input.row) }
    : null
}

function toHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((turn: Partial<ChatTurn> | null): ChatTurn[] =>
    turn && (turn.role === 'user' || turn.role === 'assistant') && typeof turn.text === 'string'
      ? [{ role: turn.role, text: turn.text }]
      : []
  )
}
