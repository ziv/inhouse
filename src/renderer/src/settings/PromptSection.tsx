import { Show } from 'solid-js'
import {
  assemblePrompt,
  LIMITS,
  type Definition,
  type DefinitionError,
  type InputSettings
} from '../../../shared/schema'
import { formatCount } from '../format'

/**
 * The parts of what the model reads that are not a question: the opening
 * instructions and how much of a message it gets to see. Below them, the
 * whole text as the model will receive it.
 */
export function PromptSection(props: {
  draft: Definition
  errors: DefinitionError[]
  /** One line on what a message costs with this draft, or null while the draft is not valid. */
  cost: string | null
  onChange: (next: Definition) => void
}) {
  const input = () => props.draft.input
  const setInput = (changes: Partial<InputSettings>): void =>
    props.onChange({ ...props.draft, input: { ...input(), ...changes } })
  const errorsAt = (where: string) => props.errors.filter((error) => error.where === where)
  const prompt = () => assemblePrompt(props.draft)

  const hint = (key: keyof InputSettings['hints'], label: string) => (
    <label class="check">
      <input
        type="checkbox"
        checked={input().hints[key]}
        onChange={(event) =>
          setInput({ hints: { ...input().hints, [key]: event.currentTarget.checked } })
        }
      />
      {label}
    </label>
  )
  const skip = (key: keyof InputSettings['skip'], label: string) => (
    <label class="check">
      <input
        type="checkbox"
        checked={input().skip[key]}
        onChange={(event) =>
          setInput({ skip: { ...input().skip, [key]: event.currentTarget.checked } })
        }
      />
      {label}
    </label>
  )

  return (
    <div class="editor">
      <label class="editor__label">
        Instructions
        <textarea
          class="field field--area"
          dir="auto"
          rows="4"
          maxlength={LIMITS.instructionsChars}
          value={props.draft.instructions}
          onInput={(event) => props.onChange({ ...props.draft, instructions: event.currentTarget.value })}
        />
      </label>
      <p class="hint">
        Who the model is and how it should judge. The questions and their answers follow this
        text by themselves.
      </p>
      {errorsAt('instructions').map((error) => (
        <p class="hint hint--danger" role="alert">
          {error.message}
        </p>
      ))}

      <fieldset class="editor__group">
        <legend>What the model reads of a message</legend>
        <label class="editor__label editor__label--inline">
          Message text, in tokens
          <input
            class="field"
            type="number"
            min={LIMITS.minBodyTokens}
            max={LIMITS.maxBodyTokens}
            step="50"
            value={input().bodyTokens}
            onChange={(event) => {
              const value = Math.round(Number(event.currentTarget.value))
              if (Number.isFinite(value)) setInput({ bodyTokens: value })
            }}
          />
        </label>
        <p class="hint">
          A token is about four letters of English and about two of Hebrew. Longer messages are
          cut at this length. Reading is most of the time a message takes.
        </p>
        {errorsAt('input').map((error) => (
          <p class="hint hint--danger" role="alert">
            {error.message}
          </p>
        ))}
        <p class="editor__sub">Also tell the model that a message</p>
        {hint('bulk', 'was sent to a mailing list or in bulk')}
        {hint('gmailTab', 'was put by Gmail under Promotions, Social, Updates or Forums')}
        {hint('starred', 'is starred or marked important in Gmail')}
        {hint('attachments', 'has attachments, and their names')}
        <p class="editor__sub">Do not ask about</p>
        {skip('sent', 'mail you sent')}
        {skip('drafts', 'drafts')}
        {skip('chats', 'chat messages')}
      </fieldset>

      <fieldset class="editor__group">
        <legend>What the model is told, in full</legend>
        <pre class="prompt" dir="auto">
          {prompt()}
        </pre>
        <p class="hint">
          {formatCount(prompt().length)} of {formatCount(LIMITS.promptChars)} characters. After
          this come the details of the message (who, when, subject) and its text.
          <Show when={props.cost}>{(cost) => <> {cost()}</>}</Show>
        </p>
      </fieldset>
    </div>
  )
}
