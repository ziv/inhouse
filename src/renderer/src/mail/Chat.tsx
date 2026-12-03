import { createSignal, For, onCleanup, Show } from 'solid-js'
import type { ChatTurn, MailFilter } from '../../../shared/mail'
import { formatCount } from '../format'
import { ArrowUpIcon, SparkleIcon, StopIcon } from '../icons'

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
  /** Height in pixels once the person has dragged it; null leaves it to the stylesheet. */
  height: number | null
}) {
  /**
   * While a message is being read and nothing has been asked yet, the
   * conversation keeps to a strip so the message has the room. It opens up
   * with the first question, and a height chosen by dragging always stands.
   */
  const compact = (): boolean => props.open !== null && props.height === null && turns().length === 0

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

  /** Asks what is in the box, or the question given. */
  async function ask(given?: string): Promise<void> {
    const question = (given ?? draft()).trim()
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

  /** What the next question will be about. */
  const scope = (): string => {
    const count = props.matching
    if (count === null) return 'About the mail on screen'
    const messages = `the ${formatCount(count)} ${count === 1 ? 'message' : 'messages'} on screen`
    return props.open ? `About the open message and ${messages}` : `About ${messages}`
  }

  /** Questions that make sense whatever is being asked about the mail. */
  const starters = (): string[] =>
    props.open
      ? ['Summarize the open message', 'What do I need to do about this message?']
      : ['What here needs my attention?', 'Summarize the mail on screen', 'Who wrote to me most?']

  return (
    <section
      class={compact() ? 'panel chat chat--compact' : 'panel chat'}
      aria-label="Ask the model"
      style={props.height === null ? undefined : { height: `${props.height}px` }}
    >
      <header class="chat__head">
        <h2>
          <SparkleIcon size={16} />
          Conversation
        </h2>
        <span class="chat__scope">{scope()}</span>
        <Show when={turns().length > 0 && asking() === null}>
          <button class="link" type="button" onClick={() => setTurns([])}>
            New conversation
          </button>
        </Show>
      </header>

      <div class="chat__turns" ref={transcript}>
        <Show when={turns().length === 0}>
          <div class="chat__empty">
            <p>
              Ask the local model about the mail the filters show. Counts and sums of money are
              worked out by the app, not guessed.
            </p>
            <div class="picks">
              <For each={starters()}>
                {(starter) => (
                  <button class="pick" type="button" onClick={() => void ask(starter)}>
                    {starter}
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>
        <For each={turns()}>
          {(turn) => (
            <div class={`chat__turn chat__turn--${turn.role}${turn.failed ? ' chat__turn--failed' : ''}`}>
              <Show
                when={turn.role === 'user' || turn.text}
                fallback={
                  <p class="chat__waiting">
                    Reading the mail
                    <span class="dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  </p>
                }
              >
                <p dir="auto">{turn.role === 'assistant' ? plainText(turn.text) : turn.text}</p>
              </Show>
              <Show when={turn.note}>
                <span class="chat__note">{turn.note}</span>
              </Show>
            </div>
          )}
        </For>
      </div>

      <form
        class="chat__form"
        onSubmit={(event) => {
          event.preventDefault()
          void ask()
        }}
      >
        <input
          class="chat__input"
          type="text"
          dir="auto"
          placeholder="Ask a question"
          aria-label="Question"
          value={draft()}
          onInput={(event) => setDraft(event.currentTarget.value)}
        />
        <Show
          when={asking() !== null}
          fallback={
            <button class="send" type="submit" aria-label="Ask" title="Ask" disabled={!draft().trim()}>
              <ArrowUpIcon size={17} />
            </button>
          }
        >
          <button class="send send--stop" type="button" aria-label="Stop" title="Stop" onClick={stop}>
            <StopIcon size={17} />
          </button>
        </Show>
      </form>
    </section>
  )
}
