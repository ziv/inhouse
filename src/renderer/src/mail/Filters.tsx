import { For } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { FieldFilter, MailFilter, MailLabel } from '../../../shared/mail'
import { enabledFields, type ChoiceField, type Definition, type Field } from '../../../shared/schema'
import { LABEL_LABELS } from '../format'
import {
  BookmarkIcon,
  CalendarIcon,
  FilterIcon,
  InboxIcon,
  MailIcon,
  SendIcon,
  SparkleIcon,
  StarIcon,
  TagIcon,
  UnreadIcon,
  UserIcon
} from '../icons'

const pressed = (on: boolean): 'true' | 'false' => (on ? 'true' : 'false')

/** Gmail's marks that read like places to look in, each with its icon. */
const PLACES: readonly { label: MailLabel | undefined; name: string; icon: () => JSX.Element }[] = [
  { label: undefined, name: 'All mail', icon: () => <MailIcon size={16} /> },
  { label: 'inbox', name: 'Inbox', icon: () => <InboxIcon size={16} /> },
  { label: 'sent', name: 'Sent', icon: () => <SendIcon size={16} /> },
  { label: 'unread', name: 'Unread', icon: () => <UnreadIcon size={16} /> },
  { label: 'starred', name: 'Starred', icon: () => <StarIcon size={16} /> },
  { label: 'important', name: 'Important', icon: () => <BookmarkIcon size={16} /> }
]

/** The tabs Gmail sorts the inbox into. */
const TABS: readonly { label: MailLabel; name: string }[] = [
  { label: 'primary', name: 'Primary' },
  { label: 'promotions', name: 'Promotions' },
  { label: 'social', name: 'Social' },
  { label: 'updates', name: 'Updates' },
  { label: 'forums', name: 'Forums' }
]

/** Whether the filter narrows anything at all. */
export function isEmptyFilter(filter: MailFilter): boolean {
  const { fields, ...rest } = filter
  return (
    Object.keys(fields ?? {}).length === 0 &&
    Object.values(rest).every((value) => value === undefined || value === false || value === '')
  )
}

/**
 * Everything the list can be narrowed by, apart from the search box above the
 * list: what is known from the mail itself (where Gmail put it, the sender,
 * dates, attachments) and what the model answered. The second part is built
 * from the questions being asked: a choice can be filtered by its values, a
 * date, a sum or a number by whether there is one, and a yes-or-no question
 * by yes.
 */
export function Filters(props: {
  definition: Definition
  filter: MailFilter
  onChange: (filter: MailFilter) => void
}) {
  const set = (changes: Partial<MailFilter>): void => props.onChange({ ...props.filter, ...changes })

  const condition = (fieldId: string): FieldFilter => props.filter.fields?.[fieldId] ?? {}

  /** Replaces the condition on one question; an empty condition is removed. */
  const setCondition = (fieldId: string, next: FieldFilter): void => {
    const fields = { ...props.filter.fields }
    const empty =
      (next.anyOf?.length ?? 0) === 0 &&
      [next.has, next.is, next.from, next.to, next.min, next.max].every((part) => part === undefined)
    if (empty) delete fields[fieldId]
    else fields[fieldId] = next
    set({ fields: Object.keys(fields).length > 0 ? fields : undefined })
  }

  const toggleOption = (fieldId: string, optionId: string): void => {
    const chosen = condition(fieldId).anyOf ?? []
    setCondition(fieldId, {
      anyOf: chosen.includes(optionId)
        ? chosen.filter((id) => id !== optionId)
        : [...chosen, optionId]
    })
  }

  const choices = (): ChoiceField[] =>
    enabledFields(props.definition).filter((field): field is ChoiceField => field.type === 'choice')
  /** Questions answered with a date, a sum, a number, or yes or no: one switch each. */
  const switches = (): Field[] =>
    enabledFields(props.definition).filter(
      (field) => field.type !== 'choice' && field.type !== 'text'
    )
  const switchedOn = (field: Field): boolean =>
    field.type === 'yesno' ? condition(field.id).is === true : condition(field.id).has === true
  const flip = (field: Field): void => {
    const on = !switchedOn(field)
    setCondition(field.id, field.type === 'yesno' ? { is: on ? true : undefined } : { has: on ? true : undefined })
  }

  return (
    <div class="filters__scroll" aria-label="Filter mail">
      <header class="filters__head">
        <h2>
          <FilterIcon size={16} />
          Filters
        </h2>
        <button
          class="link"
          disabled={isEmptyFilter({ ...props.filter, text: undefined })}
          onClick={() => props.onChange({ text: props.filter.text })}
        >
          Clear
        </button>
      </header>

      <nav class="places" aria-label="Gmail's marks">
        <For each={PLACES}>
          {(place) => (
            <button
              class="place"
              aria-pressed={pressed(props.filter.label === place.label)}
              title={place.label ? LABEL_LABELS[place.label] : undefined}
              onClick={() => set({ label: place.label })}
            >
              {place.icon()}
              {place.name}
            </button>
          )}
        </For>
      </nav>

      <section class="fgroup">
        <h3>
          <InboxIcon size={15} />
          Gmail tab
        </h3>
        <div class="picks" role="group" aria-label="Gmail tab">
          <For each={TABS}>
            {(tab) => (
              <button
                class="pick"
                aria-pressed={pressed(props.filter.label === tab.label)}
                onClick={() => set({ label: props.filter.label === tab.label ? undefined : tab.label })}
              >
                {tab.name}
              </button>
            )}
          </For>
        </div>
      </section>

      <section class="fgroup">
        <h3>
          <UserIcon size={15} />
          From
        </h3>
        <input
          class="field"
          type="search"
          dir="auto"
          placeholder="Name or address"
          aria-label="From"
          value={props.filter.from ?? ''}
          onInput={(event) => set({ from: event.currentTarget.value })}
        />
      </section>

      <section class="fgroup">
        <h3>
          <CalendarIcon size={15} />
          Dates
        </h3>
        <div class="dates">
          <span aria-hidden="true">From</span>
          <input
            class="field"
            type="date"
            aria-label="From this day"
            value={props.filter.after ?? ''}
            onInput={(event) => set({ after: event.currentTarget.value || undefined })}
          />
          <span aria-hidden="true">To</span>
          <input
            class="field"
            type="date"
            aria-label="To this day"
            value={props.filter.before ?? ''}
            onInput={(event) => set({ before: event.currentTarget.value || undefined })}
          />
        </div>
      </section>

      <For each={choices()}>
        {(field) => (
          <section class="fgroup">
            <h3 dir="auto">
              <TagIcon size={15} />
              <span class="fgroup__name">{field.name}</span>
            </h3>
            <div class="picks" role="group" aria-label={field.name}>
              <For each={field.options}>
                {(option) => (
                  <button
                    class={`pick pick--${option.color}`}
                    dir="auto"
                    aria-pressed={pressed((condition(field.id).anyOf ?? []).includes(option.id))}
                    onClick={() => toggleOption(field.id, option.id)}
                  >
                    <span class="pick__dot" aria-hidden="true" />
                    <span class="pick__name">{option.name}</span>
                  </button>
                )}
              </For>
            </div>
          </section>
        )}
      </For>

      <section class="fgroup">
        <h3>
          <SparkleIcon size={15} />
          Only with
        </h3>
        <div class="picks" role="group" aria-label="Only with">
          <For each={switches()}>
            {(field) => (
              <button
                class="pick"
                dir="auto"
                aria-pressed={pressed(switchedOn(field))}
                onClick={() => flip(field)}
              >
                <span class="pick__name">{field.name}</span>
              </button>
            )}
          </For>
          <button
            class="pick"
            aria-pressed={pressed(props.filter.hasAttachment === true)}
            onClick={() => set({ hasAttachment: !props.filter.hasAttachment })}
          >
            Attachments
          </button>
        </div>
      </section>
    </div>
  )
}
