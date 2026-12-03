import { createSignal, Show } from 'solid-js'
import {
  CHAT_LIMITS,
  DEFAULT_CHAT_SETTINGS,
  type ChatSettings
} from '../../../shared/analysis'

/**
 * How the model answers questions about the mail. None of this touches the
 * stored answers, so it is saved as it is, with no warning.
 */
export function Conversation() {
  const [saved, setSaved] = createSignal<ChatSettings | null>(null)
  const [draft, setDraft] = createSignal<ChatSettings>(DEFAULT_CHAT_SETTINGS)
  const [note, setNote] = createSignal<string | null>(null)

  void window.inhouse.getChatSettings().then((settings) => {
    setSaved(settings)
    setDraft(settings)
  })

  const change = (changes: Partial<ChatSettings>): void => {
    setDraft({ ...draft(), ...changes })
    setNote(null)
  }
  const dirty = (): boolean => JSON.stringify(draft()) !== JSON.stringify(saved())

  async function save(): Promise<void> {
    const stored = await window.inhouse.saveChatSettings(draft())
    setSaved(stored)
    setDraft(stored)
    setNote('Saved. The next question uses it.')
  }

  const tokens = (
    key: 'rowsTokens' | 'openTokens' | 'answerTokens',
    label: string,
    hint: string
  ) => (
    <>
      <label class="editor__label editor__label--inline">
        {label}
        <input
          class="field"
          type="number"
          min={CHAT_LIMITS[key][0]}
          max={CHAT_LIMITS[key][1]}
          step="100"
          value={draft()[key]}
          onChange={(event) => {
            const value = Math.round(Number(event.currentTarget.value))
            if (!Number.isFinite(value)) return
            change({ [key]: Math.min(CHAT_LIMITS[key][1], Math.max(CHAT_LIMITS[key][0], value)) })
          }}
        />
      </label>
      <p class="hint">{hint}</p>
    </>
  )

  return (
    <Show when={saved()} fallback={<p class="settings__empty">Loading…</p>}>
      <div class="editor">
        <label class="editor__label">
          Instructions
          <textarea
            class="field field--area"
            dir="auto"
            rows="9"
            maxlength={CHAT_LIMITS.instructionsChars}
            value={draft().instructions}
            onInput={(event) => change({ instructions: event.currentTarget.value })}
          />
        </label>
        <p class="hint">
          What the model is told before every question. After it the app adds how the lines about
          the messages are laid out; which answers go into those lines is set on each question,
          under "Given to the conversation about the mail".
        </p>

        <fieldset class="editor__group">
          <legend>How much it reads and writes</legend>
          {tokens(
            'rowsTokens',
            'Message lines, in tokens',
            'One line per message on screen, newest first, as many as fit. More lines means a longer wait before the answer starts: about a second for every 250 tokens.'
          )}
          {tokens('openTokens', 'The open message, in tokens', 'How much of the message being read is included in full.')}
          {tokens('answerTokens', 'Longest answer, in tokens', 'An answer is cut off at this length.')}
        </fieldset>

        <div class="editor__actions">
          <button
            class="button"
            onClick={() => change({ ...DEFAULT_CHAT_SETTINGS })}
            disabled={JSON.stringify(draft()) === JSON.stringify(DEFAULT_CHAT_SETTINGS)}
          >
            Back to the built-in settings
          </button>
          <button class="button button--primary" disabled={!dirty()} onClick={() => void save()}>
            Save
          </button>
          <Show when={note()}>{(text) => <span class="hint">{text()}</span>}</Show>
        </div>
      </div>
    </Show>
  )
}
