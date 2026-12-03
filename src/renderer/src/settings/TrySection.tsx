import { createSignal, For, onCleanup, Show, untrack } from 'solid-js'
import type { TryEvent } from '../../../shared/analysis'
import { enabledFields, type Definition } from '../../../shared/schema'
import { AnswerMarks, AnswerTexts } from '../Answers'
import { senderName } from '../format'

type Result = Extract<TryEvent, { type: 'result' }>

/**
 * Asks the questions as they stand in the editor about a few recent messages,
 * so a change can be judged before it is saved and the answers are deleted.
 */
export function TrySection(props: {
  /** The questions being edited. Null while they are not valid. */
  draft: Definition | null
  /** The questions in use, which the stored answers belong to. */
  saved: Definition
  /** Whether the draft differs from what is saved. */
  changed: boolean
}) {
  const [results, setResults] = createSignal<Result[]>([])
  /** Id of the run in progress; "starting" before it has one. */
  const [running, setRunning] = createSignal<number | 'starting' | null>(null)
  const [error, setError] = createSignal<string | null>(null)
  /** The questions the results on screen were given to. */
  const [asked, setAsked] = createSignal<Definition | null>(null)

  const stopListening = window.inhouse.onTryEvent((event) => {
    if (event.id !== running()) return
    if (event.type === 'result') {
      setResults((all) => [...all, event])
    } else {
      if (event.type === 'error') setError(event.message)
      setRunning(null)
    }
  })
  onCleanup(() => {
    stopListening()
    if (untrack(running) !== null) void window.inhouse.cancelTry()
  })

  async function start(): Promise<void> {
    const draft = props.draft
    if (!draft) return
    setResults([])
    setError(null)
    setAsked(draft)
    setRunning('starting')
    setRunning(await window.inhouse.tryDefinition(draft))
  }

  const fields = () => enabledFields(asked() ?? props.saved)
  const storedFields = () => enabledFields(props.saved)

  return (
    <div class="editor">
      <p class="lead">
        Ask the questions as they are now in the editor about the ten newest messages. Nothing is
        saved and no answer is deleted.
      </p>
      <div class="editor__actions">
        <Show
          when={running() === null}
          fallback={
            <button class="button" onClick={() => void window.inhouse.cancelTry()}>
              Stop
            </button>
          }
        >
          <button class="button button--primary" disabled={!props.draft} onClick={() => void start()}>
            Try on recent messages
          </button>
        </Show>
        <Show when={running() !== null}>
          <span class="status">
            <span class="spinner" aria-hidden="true" />
            Asking the model… background analysis waits meanwhile.
          </span>
        </Show>
      </div>
      <Show when={!props.draft}>
        <p class="hint hint--danger">Fix the problems in the questions first.</p>
      </Show>
      <Show when={error()}>
        {(message) => (
          <p class="hint hint--danger" role="alert">
            {message()}
          </p>
        )}
      </Show>

      <ul class="tries">
        <For each={results()}>
          {(result) => (
            <li class="try">
              <p class="try__source" dir="auto">
                <strong>{result.message.subject ?? '(no subject)'}</strong> ·{' '}
                {senderName(result.message.from)} · {result.seconds.toFixed(1)} s
              </p>
              <Show
                when={result.answers}
                fallback={<p class="hint hint--danger">The model's answer could not be read.</p>}
              >
                {(answers) => (
                  <div class="try__answers">
                    <AnswerMarks fields={fields()} answers={answers()} everything />
                    <AnswerTexts fields={fields()} answers={answers()} labelled />
                  </div>
                )}
              </Show>
              <Show when={props.changed && result.stored}>
                {(stored) => (
                  <div class="try__answers try__answers--stored">
                    <span class="try__label">Stored now</span>
                    <AnswerMarks fields={storedFields()} answers={stored()} everything />
                    <AnswerTexts fields={storedFields()} answers={stored()} labelled />
                  </div>
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
    </div>
  )
}
