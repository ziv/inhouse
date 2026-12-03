import { For, Show } from 'solid-js'
import {
  FIELD_TYPES,
  LIMITS,
  OPTION_COLORS,
  TEXT_LANGUAGES,
  type ChoiceField,
  type Definition,
  type DefinitionError,
  type Field,
  type FieldType,
  type Option,
  type OptionColor,
  type TextLanguage
} from '../../../shared/schema'
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  CopyIcon,
  PlusIcon,
  TrashIcon
} from '../icons'
import {
  duplicateField,
  FIELD_TYPE_NAMES,
  moved,
  newField,
  newOption,
  removeField,
  replaceField,
  shownIn,
  withType
} from './draft'

const LANGUAGE_NAMES: Record<TextLanguage, string> = {
  match: 'The language of the message',
  english: 'English',
  hebrew: 'Hebrew'
}

const whole = (text: string, low: number, high: number, fallback: number): number => {
  const value = Math.round(Number(text))
  return Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback
}

/**
 * The questions the model is asked about every message: which there are, in
 * what order, how each is answered, and where the answers show up.
 */
export function Questions(props: {
  draft: Definition
  errors: DefinitionError[]
  /** Id of the question being edited. */
  selected: string | null
  onSelect: (id: string | null) => void
  onChange: (next: Definition) => void
}) {
  // Rows and the editor are keyed by id, which stays the same while a question
  // is edited, so typing does not rebuild the box being typed into.
  const ids = (): string[] => props.draft.fields.map((field) => field.id)
  const field = (id: string): Field | undefined =>
    props.draft.fields.find((candidate) => candidate.id === id)
  const names = (): string[] => props.draft.fields.map((candidate) => candidate.name)
  const enabledCount = (): number => props.draft.fields.filter((candidate) => candidate.enabled).length
  const hasError = (id: string): boolean => props.errors.some((error) => error.where === `field:${id}`)

  function add(): void {
    const added = newField('choice', names())
    // Past the limit a new question starts off, so the draft stays valid.
    if (enabledCount() >= LIMITS.maxEnabledFields) added.enabled = false
    // A new answer is shown in the list and given to the conversation, like the built-in ones.
    const display = props.draft.display
    props.onChange({
      ...props.draft,
      fields: [...props.draft.fields, added],
      display: {
        ...display,
        listChips: [...display.listChips, added.id],
        chat: [...display.chat, added.id]
      }
    })
    props.onSelect(added.id)
  }

  function move(id: string, by: -1 | 1): void {
    const index = props.draft.fields.findIndex((candidate) => candidate.id === id)
    props.onChange({ ...props.draft, fields: moved(props.draft.fields, index, by) })
  }

  return (
    <div class="questions">
      <div class="questions__list">
        <ul class="qlist">
          <For each={ids()}>
            {(id, index) => (
              <li
                class="qlist__row"
                data-selected={props.selected === id ? 'true' : 'false'}
                data-off={field(id)?.enabled ? 'false' : 'true'}
              >
                <button class="qlist__name" dir="auto" onClick={() => props.onSelect(id)}>
                  <span>{field(id)?.name || '(no name)'}</span>
                  <small>
                    {FIELD_TYPE_NAMES[field(id)?.type ?? 'text']}
                    {field(id)?.enabled ? '' : ' · off'}
                    {hasError(id) ? ' · needs fixing' : ''}
                  </small>
                </button>
                <button
                  class="icon-button"
                  title="Ask earlier"
                  aria-label={`Move ${field(id)?.name ?? ''} up`}
                  disabled={index() === 0}
                  onClick={() => move(id, -1)}
                >
                  <ChevronUpIcon size={16} />
                </button>
                <button
                  class="icon-button"
                  title="Ask later"
                  aria-label={`Move ${field(id)?.name ?? ''} down`}
                  disabled={index() === ids().length - 1}
                  onClick={() => move(id, 1)}
                >
                  <ChevronDownIcon size={16} />
                </button>
              </li>
            )}
          </For>
        </ul>
        <button
          class="button"
          disabled={props.draft.fields.length >= LIMITS.maxFields}
          onClick={add}
        >
          <PlusIcon size={16} />
          Add a question
        </button>
        <p class="hint">
          Questions are asked in this order. Up to {LIMITS.maxEnabledFields} can be on at once;
          each one adds to the time a message takes.
        </p>
      </div>

      <div class="questions__editor">
        <Show
          when={props.selected !== null && field(props.selected)}
          fallback={<p class="settings__empty">Choose a question to edit it.</p>}
        >
          {(found) => (
            <FieldEditor
              field={found()}
              draft={props.draft}
              errors={props.errors.filter((error) => error.where === `field:${found().id}`)}
              onChange={props.onChange}
              onSelect={props.onSelect}
            />
          )}
        </Show>
      </div>
    </div>
  )
}

function FieldEditor(props: {
  field: Field
  draft: Definition
  errors: DefinitionError[]
  onChange: (next: Definition) => void
  onSelect: (id: string | null) => void
}) {
  const change = (changes: Partial<Field>): void =>
    props.onChange(replaceField(props.draft, { ...props.field, ...changes } as Field))
  const display = () => props.draft.display
  const show = (list: 'listChips' | 'tallies' | 'chat', on: boolean): void =>
    props.onChange({ ...props.draft, display: shownIn(display(), list, props.field.id, on) })
  const names = (): string[] => props.draft.fields.map((candidate) => candidate.name)

  function changeType(type: FieldType): void {
    if (type === props.field.type) return
    const id = props.field.id
    const next = withType(props.field, type)
    // Places that only take another kind of answer no longer apply.
    const current = display()
    props.onChange({
      ...replaceField(props.draft, next),
      display: {
        listSummary: current.listSummary === id && type !== 'text' ? null : current.listSummary,
        listChips: type === 'text' ? current.listChips.filter((other) => other !== id) : current.listChips,
        tallies: type === 'choice' ? current.tallies : current.tallies.filter((other) => other !== id),
        chat: current.chat
      }
    })
  }

  function duplicate(): void {
    const copy = duplicateField(props.field, names())
    const at = props.draft.fields.findIndex((candidate) => candidate.id === props.field.id)
    const fields = [...props.draft.fields]
    fields.splice(at + 1, 0, copy)
    props.onChange({ ...props.draft, fields })
    props.onSelect(copy.id)
  }

  function remove(): void {
    props.onChange(removeField(props.draft, props.field.id))
    props.onSelect(null)
  }

  return (
    <div class="editor">
      <For each={props.errors}>
        {(error) => (
          <p class="hint hint--danger" role="alert">
            {error.message}
          </p>
        )}
      </For>

      <div class="editor__row editor__row--split">
        <label class="editor__label">
          Name
          <input
            class="field"
            dir="auto"
            maxlength={LIMITS.nameChars}
            value={props.field.name}
            onInput={(event) => change({ name: event.currentTarget.value })}
          />
        </label>
        <label class="editor__label">
          Answered with
          <select
            class="field"
            value={props.field.type}
            onChange={(event) => changeType(event.currentTarget.value as FieldType)}
          >
            <For each={FIELD_TYPES}>
              {(type) => <option value={type}>{FIELD_TYPE_NAMES[type]}</option>}
            </For>
          </select>
        </label>
      </div>
      <p class="hint">
        The name is what the model writes before its answer and what the app shows. Any language;
        no colon.
      </p>

      <label class="editor__label">
        What the model is told
        <textarea
          class="field field--area"
          dir="auto"
          rows="3"
          maxlength={LIMITS.questionChars}
          value={props.field.question}
          onInput={(event) => change({ question: event.currentTarget.value })}
        />
      </label>

      <label class="check">
        <input
          type="checkbox"
          checked={props.field.enabled}
          onChange={(event) => change({ enabled: event.currentTarget.checked })}
        />
        Ask this question
      </label>

      <Show when={props.field.type === 'choice'}>
        <OptionsEditor
          field={props.field as ChoiceField}
          onChange={(options) => change({ options } as Partial<Field>)}
        />
      </Show>

      <Show when={props.field.type === 'text' && props.field}>
        {(text) => (
          <div class="editor__row editor__row--split">
            <label class="editor__label">
              Longest answer, in characters
              <input
                class="field"
                type="number"
                min={LIMITS.minTextChars}
                max={LIMITS.maxTextChars}
                value={(text() as { maxChars: number }).maxChars}
                onChange={(event) =>
                  change({
                    maxChars: whole(event.currentTarget.value, LIMITS.minTextChars, LIMITS.maxTextChars, 220)
                  } as Partial<Field>)
                }
              />
            </label>
            <label class="editor__label">
              Written in
              <select
                class="field"
                value={(text() as { language: TextLanguage }).language}
                onChange={(event) =>
                  change({ language: event.currentTarget.value as TextLanguage } as Partial<Field>)
                }
              >
                <For each={TEXT_LANGUAGES}>
                  {(language) => <option value={language}>{LANGUAGE_NAMES[language]}</option>}
                </For>
              </select>
            </label>
          </div>
        )}
      </Show>

      <Show when={props.field.type === 'date' && props.field}>
        {(date) => (
          <label class="check">
            <input
              type="checkbox"
              checked={(date() as { notBeforeMessage: boolean }).notBeforeMessage}
              onChange={(event) =>
                change({ notBeforeMessage: event.currentTarget.checked } as Partial<Field>)
              }
            />
            Drop a date that is earlier than the message itself
          </label>
        )}
      </Show>

      <Show when={props.field.type !== 'choice' && props.field.type !== 'text' && props.field.type !== 'yesno'}>
        <p class="hint">The model may answer "none"; the message then has no answer to this question.</p>
      </Show>

      <fieldset class="editor__group">
        <legend>Where the answer shows</legend>
        <Show
          when={props.field.type === 'text'}
          fallback={
            <label class="check">
              <input
                type="checkbox"
                checked={display().listChips.includes(props.field.id)}
                onChange={(event) => show('listChips', event.currentTarget.checked)}
              />
              In the message list
            </label>
          }
        >
          <label class="check">
            <input
              type="checkbox"
              checked={display().listSummary === props.field.id}
              onChange={(event) =>
                props.onChange({
                  ...props.draft,
                  display: { ...display(), listSummary: event.currentTarget.checked ? props.field.id : null }
                })
              }
            />
            As the second line of a message in the list
          </label>
        </Show>
        <Show when={props.field.type === 'choice'}>
          <label class="check">
            <input
              type="checkbox"
              checked={display().tallies.includes(props.field.id)}
              onChange={(event) => show('tallies', event.currentTarget.checked)}
            />
            Counted on the Status screen
          </label>
        </Show>
        <label class="check">
          <input
            type="checkbox"
            checked={display().chat.includes(props.field.id)}
            onChange={(event) => show('chat', event.currentTarget.checked)}
          />
          Given to the conversation about the mail
        </label>
        <p class="hint">Changing these never deletes answers.</p>
      </fieldset>

      <div class="editor__actions">
        <button
          class="button"
          disabled={props.draft.fields.length >= LIMITS.maxFields}
          onClick={duplicate}
        >
          <CopyIcon size={16} />
          Duplicate
        </button>
        <button class="button button--quiet" disabled={props.draft.fields.length <= 1} onClick={remove}>
          <TrashIcon size={16} />
          Delete this question
        </button>
      </div>
    </div>
  )
}

/** The values a choice can take: any number of them, from two up. */
function OptionsEditor(props: { field: ChoiceField; onChange: (options: Option[]) => void }) {
  const ids = (): string[] => props.field.options.map((option) => option.id)
  const option = (id: string): Option | undefined =>
    props.field.options.find((candidate) => candidate.id === id)
  const change = (id: string, changes: Partial<Option>): void =>
    props.onChange(
      props.field.options.map((current) => (current.id === id ? { ...current, ...changes } : current))
    )
  const move = (id: string, by: -1 | 1): void =>
    props.onChange(moved(props.field.options, ids().indexOf(id), by))

  return (
    <fieldset class="editor__group">
      <legend>Possible answers</legend>
      <ul class="options">
        <For each={ids()}>
          {(id, index) => (
            <li class="option">
              <input
                class="field option__name"
                dir="auto"
                aria-label="Answer"
                placeholder="Answer"
                maxlength={LIMITS.nameChars}
                value={option(id)?.name ?? ''}
                onInput={(event) => change(id, { name: event.currentTarget.value })}
              />
              <input
                class="field option__hint"
                dir="auto"
                aria-label="When to choose it"
                placeholder="When to choose it (the model reads this)"
                maxlength={LIMITS.hintChars}
                value={option(id)?.hint ?? ''}
                onInput={(event) => change(id, { hint: event.currentTarget.value })}
              />
              <span class="tones" role="group" aria-label="Colour">
                <For each={OPTION_COLORS}>
                  {(color: OptionColor) => (
                    <button
                      class={`tones__tone tone--${color}`}
                      type="button"
                      title={color}
                      aria-label={color}
                      aria-pressed={(option(id)?.color ?? 'gray') === color ? 'true' : 'false'}
                      onClick={() => change(id, { color })}
                    />
                  )}
                </For>
              </span>
              <label class="check" title="For an answer that means there is nothing to see">
                <input
                  type="checkbox"
                  checked={option(id)?.quiet ?? false}
                  onChange={(event) => change(id, { quiet: event.currentTarget.checked })}
                />
                Hide
              </label>
              <button
                class="icon-button"
                aria-label="Move up"
                disabled={index() === 0}
                onClick={() => move(id, -1)}
              >
                <ChevronUpIcon size={16} />
              </button>
              <button
                class="icon-button"
                aria-label="Move down"
                disabled={index() === ids().length - 1}
                onClick={() => move(id, 1)}
              >
                <ChevronDownIcon size={16} />
              </button>
              <button
                class="icon-button"
                aria-label="Remove this answer"
                title="Remove"
                disabled={props.field.options.length <= LIMITS.minOptions}
                onClick={() => props.onChange(props.field.options.filter((current) => current.id !== id))}
              >
                <CloseIcon size={16} />
              </button>
            </li>
          )}
        </For>
      </ul>
      <button
        class="button"
        disabled={props.field.options.length >= LIMITS.maxOptions}
        onClick={() =>
          props.onChange([
            ...props.field.options,
            newOption(props.field.options.map((current) => current.name))
          ])
        }
      >
        <PlusIcon size={16} />
        Add an answer
      </button>
      <p class="hint">
        The model picks exactly one. "Hide" keeps an answer out of the message list; the colour is
        how it shows there.
      </p>
    </fieldset>
  )
}
