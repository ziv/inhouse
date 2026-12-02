import { For } from 'solid-js'
import {
  MAIL_CATEGORIES,
  MAIL_IMPORTANCE,
  type MailAction
} from '../../../shared/analysis'
import { MAIL_LABELS, type MailFilter, type MailLabel } from '../../../shared/mail'
import {
  CATEGORY_LABELS,
  formatCount,
  IMPORTANCE_LABELS,
  LABEL_LABELS
} from '../format'

/** In the filter, mail that asks for nothing has to be nameable too. */
const ACTION_FILTER_LABELS: Record<MailAction, string> = {
  reply: 'Reply',
  do: 'To do',
  read: 'Read',
  none: 'Nothing to do'
}

/** Mail that needs something first, mail that needs nothing last. */
const ACTION_ORDER: readonly MailAction[] = ['reply', 'do', 'read', 'none']

const pressed = (on: boolean): 'true' | 'false' => (on ? 'true' : 'false')

/** Whether the filter narrows anything at all. */
export function isEmptyFilter(filter: MailFilter): boolean {
  return Object.values(filter).every(
    (value) => value === undefined || value === false || value === '' || (Array.isArray(value) && value.length === 0)
  )
}

/**
 * Everything the list can be narrowed by: what is known from the mail itself
 * (words, sender, dates, Gmail's marks, attachments) and what the model found
 * (category, what it asks for, importance, a deadline, an amount).
 */
export function Filters(props: {
  filter: MailFilter
  /** Messages matching the filter, or null while it is being counted. */
  matching: number | null
  onChange: (filter: MailFilter) => void
  onRefresh: () => void
}) {
  const set = (changes: Partial<MailFilter>): void => props.onChange({ ...props.filter, ...changes })

  /** Adds the value to a multiple-choice part of the filter, or removes it if it is there. */
  const toggle = <K extends 'categories' | 'actions' | 'importance'>(
    key: K,
    value: NonNullable<MailFilter[K]>[number]
  ): void => {
    const current = (props.filter[key] ?? []) as string[]
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value]
    set({ [key]: next } as Partial<MailFilter>)
  }
  const chosen = (key: 'categories' | 'actions' | 'importance', value: string): boolean =>
    ((props.filter[key] ?? []) as string[]).includes(value)

  return (
    <section class="filters" aria-label="Filter mail">
      <div class="filters__row">
        <input
          class="field field--grow"
          type="search"
          placeholder="Search subject, people and summaries"
          aria-label="Search"
          value={props.filter.text ?? ''}
          onInput={(event) => set({ text: event.currentTarget.value })}
        />
        <input
          class="field"
          type="search"
          placeholder="From"
          aria-label="From"
          value={props.filter.from ?? ''}
          onInput={(event) => set({ from: event.currentTarget.value })}
        />
        <select
          class="field"
          aria-label="Gmail mark"
          value={props.filter.label ?? ''}
          onChange={(event) =>
            set({ label: (event.currentTarget.value || undefined) as MailLabel | undefined })
          }
        >
          <option value="">All mail</option>
          <For each={MAIL_LABELS}>{(label) => <option value={label}>{LABEL_LABELS[label]}</option>}</For>
        </select>
        <label class="filters__date">
          From
          <input
            class="field"
            type="date"
            value={props.filter.after ?? ''}
            onInput={(event) => set({ after: event.currentTarget.value || undefined })}
          />
        </label>
        <label class="filters__date">
          to
          <input
            class="field"
            type="date"
            value={props.filter.before ?? ''}
            onInput={(event) => set({ before: event.currentTarget.value || undefined })}
          />
        </label>
      </div>

      <div class="filters__row">
        <div class="filters__group" role="group" aria-label="Category">
          <For each={MAIL_CATEGORIES}>
            {(category) => (
              <button
                class="pick"
                aria-pressed={pressed(chosen('categories', category))}
                onClick={() => toggle('categories', category)}
              >
                {CATEGORY_LABELS[category]}
              </button>
            )}
          </For>
        </div>
      </div>

      <div class="filters__row">
        <div class="filters__group" role="group" aria-label="What it asks for">
          <For each={ACTION_ORDER}>
            {(action) => (
              <button
                class="pick"
                aria-pressed={pressed(chosen('actions', action))}
                onClick={() => toggle('actions', action)}
              >
                {ACTION_FILTER_LABELS[action]}
              </button>
            )}
          </For>
        </div>
        <div class="filters__group" role="group" aria-label="Importance">
          <For each={[...MAIL_IMPORTANCE].reverse()}>
            {(importance) => (
              <button
                class="pick"
                aria-pressed={pressed(chosen('importance', importance))}
                onClick={() => toggle('importance', importance)}
              >
                {IMPORTANCE_LABELS[importance]}
              </button>
            )}
          </For>
        </div>
        <div class="filters__group" role="group" aria-label="Has">
          <button
            class="pick"
            aria-pressed={pressed(props.filter.hasDeadline === true)}
            onClick={() => set({ hasDeadline: !props.filter.hasDeadline })}
          >
            Has a deadline
          </button>
          <button
            class="pick"
            aria-pressed={pressed(props.filter.hasAmount === true)}
            onClick={() => set({ hasAmount: !props.filter.hasAmount })}
          >
            Has an amount
          </button>
          <button
            class="pick"
            aria-pressed={pressed(props.filter.hasAttachment === true)}
            onClick={() => set({ hasAttachment: !props.filter.hasAttachment })}
          >
            Has attachments
          </button>
        </div>

        <span class="filters__count">
          {props.matching === null
            ? ''
            : `${formatCount(props.matching)} ${props.matching === 1 ? 'message' : 'messages'}`}
        </span>
        <button class="link" onClick={() => props.onRefresh()}>
          Refresh
        </button>
        <button class="link" disabled={isEmptyFilter(props.filter)} onClick={() => props.onChange({})}>
          Clear
        </button>
      </div>
    </section>
  )
}
