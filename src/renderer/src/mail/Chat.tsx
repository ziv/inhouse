import { createSignal, For, onCleanup, Show } from 'solid-js'
import type { ChatTurn, MailFilter } from '../../../shared/mail'
import { formatCount } from '../format'

/** Removes Markdown emphasis and turns Markdown bullets into plain ones. */
function plainText(text: string): string {
  return text.replace(/\*\*/g, '').replace(/^(\s*)[*-]\s+/gm, '$1• ')
}

interface Turn extends ChatTurn {
  /** Under an answer: how much of the mail the model read for it. */
  note?: string
  failed?: boolean
}

/**
 * A conversation with the local model about the mail on screen: whatever the
 * filter shows, plus the message that is open. Changing the filter changes
 * what the next question is about.
 */
export function Chat(props: {
  filter: MailFilter
  open: { accountId: string; id: string } | null
  /** Messages the filter matches, or null while that is being counted. */
  matching: number | null
}) {
  const [turns, setTurns] = createSignal<Turn[]>([])
  const [draft, setDraft] = createSignal('')
  /** Id of the answer being written, or null. "pending" covers the moment before it has one. */
  const [asking, setAsking] = createSignal<number | 'pending' | null>(null)
  let transcript: HTMLDivElement | undefined

  /** Changes the answer being written, which is always the last turn. */
  const updateAnswer = (change: (turn: Turn) => Turn): void => {
    setTurns((all) => all.map((turn, index) => (index === all.length - 1 ? change(turn) : turn)))
    queueMicrotask(() => transcript?.scrollTo({ top: transcript.scrollHeight }))
  }

  const stopListening = window.inhouse.onChatEvent((event) => {
    if (event.id !== asking()) return
    if (event.type === 'text') {
      updateAnswer((turn) => ({ ...turn, text: turn.text + event.text }))
    } else if (event.type === 'scope') {
      const note =
        event.matching === 0
          ? 'No messages on screen'
          : event.included < event.matching
            ? `Read the newest ${formatCount(event.included)} of ${formatCount(event.matching)} messages on screen`
            : `Read all ${formatCount(event.matching)} messages on screen`
      updateAnswer((turn) => ({ ...turn, note }))
    } else {
      if (event.type === 'error') {
        updateAnswer((turn) => ({ ...turn, text: turn.text || event.message, failed: true }))
      }
      setAsking(null)
    }
  })
  onCleanup(() => {
    stopListening()
    const id = asking()
    if (typeof id === 'number') void window.inhouse.cancelChat(id)
  })

  async function ask(): Promise<void> {
    const question = draft().trim()
    if (!question || asking() !== null) return
    // Only finished exchanges are context for the next question.
    const history = turns()
      .filter((turn) => !turn.failed && turn.text)
      .map(({ role, text }) => ({ role, text }))
    setTurns([...turns(), { role: 'user', text: question }, { role: 'assistant', text: '' }])
    setDraft('')
    setAsking('pending')
    queueMicrotask(() => transcript?.scrollTo({ top: transcript.scrollHeight }))
    try {
      const id = await window.inhouse.askMail({
        question,
        filter: props.filter,
        open: props.open,
        history
      })
      // The answer may already have failed before its id arrived.
      if (asking() === 'pending') setAsking(id)
    } catch (err) {
      updateAnswer((turn) => ({
        ...turn,
        text: err instanceof Error ? err.message : 'Could not ask the model.',
        failed: true
      }))
      setAsking(null)
    }
  }

  function stop(): void {
    const id = asking()
    if (typeof id === 'number') void window.inhouse.cancelChat(id)
  }

  const about = (): string => {
    const count = props.matching
    if (count === null) return 'Ask about the mail on screen'
    const messages = `${formatCount(count)} ${count === 1 ? 'message' : 'messages'} on screen`
    return props.open ? `Ask about the open message or the ${messages}` : `Ask about the ${messages}`
  }

  return (
    <section class="chat" aria-label="Ask the model">
      <Show when={turns().length > 0}>
        <div class="chat__turns" ref={transcript}>
          <For each={turns()}>
            {(turn) => (
              <div class={`chat__turn chat__turn--${turn.role}${turn.failed ? ' chat__turn--failed' : ''}`}>
                <p dir="auto">
                  {turn.role === 'assistant'
                    ? plainText(turn.text) || 'Reading the mail…'
                    : turn.text}
                </p>
                <Show when={turn.note}>
                  <span class="chat__note">{turn.note}</span>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>
      <form
        class="chat__form"
        onSubmit={(event) => {
          event.preventDefault()
          void ask()
        }}
      >
        <input
          class="field field--grow"
          type="text"
          dir="auto"
          placeholder={about()}
          aria-label="Question"
          value={draft()}
          onInput={(event) => setDraft(event.currentTarget.value)}
        />
        <Show
          when={asking() !== null}
          fallback={
            <button class="button button--primary" type="submit" disabled={!draft().trim()}>
              Ask
            </button>
          }
        >
          <button class="button" type="button" onClick={stop}>
            Stop
          </button>
        </Show>
        <Show when={turns().length > 0 && asking() === null}>
          <button class="link" type="button" onClick={() => setTurns([])}>
            New conversation
          </button>
        </Show>
      </form>
    </section>
  )
}
