import { For } from 'solid-js'

const LABELS = ['Mailbox', 'Model', 'Mail']

/** Progress through first-run setup. `current` is the index of the active step. */
export function Steps(props: { current: number }) {
  return (
    <ol class="steps" aria-label="Setup progress">
      <For each={LABELS}>
        {(label, index) => (
          <li
            class="steps__item"
            data-state={
              index() < props.current
                ? 'complete'
                : index() === props.current
                  ? 'current'
                  : 'upcoming'
            }
            aria-current={index() === props.current ? 'step' : undefined}
          >
            <span class="steps__dot" />
            {label}
          </li>
        )}
      </For>
    </ol>
  )
}
