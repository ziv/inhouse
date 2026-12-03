import { For, Show } from 'solid-js'
import type { Answers, Definition, Field, OptionColor } from '../../shared/schema'
import { formatDay, formatMoney } from './format'

// How the model's answers are shown, wherever they are shown. Which questions
// there are and what their answers look like comes from the definition.

interface Mark {
  text: string
  /** A coloured chip for a choice; null for a plain fact such as a date or a sum. */
  color: OptionColor | null
}

function markOf(field: Field, answers: Answers, everything: boolean): Mark | null {
  const answer = answers[field.id]
  if (!answer) return null
  switch (answer.type) {
    case 'choice': {
      if (field.type !== 'choice') return null
      const option = field.options.find((candidate) => candidate.id === answer.optionId)
      // A value marked as nothing to see is only shown where everything is.
      if (!option || (option.quiet && !everything)) return null
      return { text: everything ? `${field.name}: ${option.name}` : option.name, color: option.color }
    }
    case 'yesno':
      if (answer.value) return { text: field.name, color: 'blue' }
      return everything ? { text: `${field.name}: no`, color: null } : null
    case 'date':
      return { text: `${field.name}: ${formatDay(answer.date)}`, color: null }
    case 'money':
      return { text: `${field.name}: ${formatMoney(answer.amount, answer.currency)}`, color: null }
    case 'number':
      return { text: `${field.name}: ${answer.value.toLocaleString('en-US')}`, color: null }
    case 'text':
      // Free text is a line of its own, not a mark.
      return null
  }
}

/** The questions with these ids that are being asked, in the order given. */
export function fieldsById(definition: Definition, ids: readonly string[]): Field[] {
  return ids.flatMap((id) => {
    const field = definition.fields.find((candidate) => candidate.id === id)
    return field?.enabled ? [field] : []
  })
}

/**
 * The short answers about one message as a row of chips and facts.
 * `everything` also shows the values that are normally kept quiet, each with
 * the name of its question: for the place where a message is read in full.
 */
export function AnswerMarks(props: {
  fields: readonly Field[]
  answers: Answers
  everything?: boolean
}) {
  const marks = (): Mark[] =>
    props.fields.flatMap((field) => {
      const mark = markOf(field, props.answers, props.everything === true)
      return mark ? [mark] : []
    })
  return (
    <Show when={marks().length > 0}>
      <span class="marks">
        <For each={marks()}>
          {(mark) => (
            <span class={mark.color ? `chip chip--${mark.color}` : 'fact'} dir="auto">
              {mark.text}
            </span>
          )}
        </For>
      </span>
    </Show>
  )
}

/** The free-text answers about one message, each as a line. */
export function AnswerTexts(props: { fields: readonly Field[]; answers: Answers; labelled?: boolean }) {
  const texts = (): { name: string; text: string }[] =>
    props.fields.flatMap((field) => {
      const answer = props.answers[field.id]
      return answer?.type === 'text' ? [{ name: field.name, text: answer.text }] : []
    })
  return (
    <For each={texts()}>
      {(entry) => (
        // Mail is as often in Hebrew as in English; let each line pick its own direction.
        <p class="answer-text" dir="auto">
          <Show when={props.labelled}>
            <span class="answer-text__name">{entry.name}</span>{' '}
          </Show>
          {entry.text}
        </p>
      )}
    </For>
  )
}

/** The text shown as the second line of a list row, when the model wrote one. */
export function summaryOf(definition: Definition, answers: Answers | null): string | null {
  const id = definition.display.listSummary
  const answer = id && answers ? answers[id] : undefined
  return answer?.type === 'text' ? answer.text : null
}
