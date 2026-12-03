import { For, Show } from 'solid-js'
import {
  MAIL_LABELS,
  type FieldFilter,
  type MailFilter,
  type MailLabel
} from '../../../shared/mail'
import { enabledFields, type ChoiceField, type Definition, type Field } from '../../../shared/schema'
import { formatCount, LABEL_LABELS } from '../format'

const pressed = (on: boolean): 'true' | 'false' => (on ? 'true' : 'false')

/** Whether the filter narrows anything at all. */
export function isEmptyFilter(filter: MailFilter): boolean {
  const { fields, ...rest } = filter
  return (
    Object.keys(fields ?? {}).length === 0 &&
    Object.values(rest).every((value) => value === undefined || value === false || value === '')
  )
}

/**
 * Everything the list can be narrowed by: what is known from the mail itself
 * (words, sender, dates, Gmail's marks, attachments) and what the model
 * answered. The second part is built from the questions being asked: a choice
 * can be filtered by its values, a date, a sum or a number by whether there is
 * one, and a yes-or-no question by yes.
 */
export function Filters(props: {
  definition: Definition
  filter: MailFilter
  /** Messages matching the filter, or null while it is being counted. */
  matching: number | null
  onChange: (filter: MailFilter) => void
  onRefresh: () => void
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
    <section class="filters" aria-label="Filter mail">
      <div class="filters__row">
        <input
          class="field field--grow"
          type="search"
          placeholder="Search subject, people and what the model wrote"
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

      <For each={choices()}>
        {(field) => (
          <div class="filters__row">
            <span class="filters__name" dir="auto">
              {field.name}
            </span>
            <div class="filters__group" role="group" aria-label={field.name}>
              <For each={field.options}>
                {(option) => (
                  <button
                    class="pick"
                    dir="auto"
                    aria-pressed={pressed((condition(field.id).anyOf ?? []).includes(option.id))}
                    onClick={() => toggleOption(field.id, option.id)}
                  >
                    {option.name}
                  </button>
                )}
              </For>
            </div>
          </div>
        )}
      </For>

      <div class="filters__row">
        <div class="filters__group" role="group" aria-label="Has">
          <For each={switches()}>
            {(field) => (
              <button
                class="pick"
                dir="auto"
                aria-pressed={pressed(switchedOn(field))}
                onClick={() => flip(field)}
              >
                {field.type === 'yesno' ? field.name : `Has ${field.name}`}
              </button>
            )}
          </For>
          <button
            class="pick"
            aria-pressed={pressed(props.filter.hasAttachment === true)}
            onClick={() => set({ hasAttachment: !props.filter.hasAttachment })}
          >
            Has attachments
          </button>
        </div>

        <span class="filters__count">
          <Show when={props.matching !== null}>
            {`${formatCount(props.matching ?? 0)} ${props.matching === 1 ? 'message' : 'messages'}`}
          </Show>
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
