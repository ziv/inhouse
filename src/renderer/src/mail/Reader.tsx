import { createSignal, For, Show } from 'solid-js'
import type { MailDetail } from '../../../shared/mail'
import { enabledFields, type Definition } from '../../../shared/schema'
import { AnswerMarks, AnswerTexts } from '../Answers'
import { avatarOf, formatBytes, formatFullDate, senderName } from '../format'
import {
  BackIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  PaperclipIcon,
  SparkleIcon
} from '../icons'

/**
 * Wraps the HTML of a message for display in a frame that can do nothing: the
 * frame is sandboxed (no scripts, no forms, no access to the app), and this
 * policy keeps it from loading anything from the network, which is also what
 * stops the sender from learning that the message was opened.
 */
function frameDocument(html: string): string {
  // A message must not be able to send the frame elsewhere by itself.
  const safe = html.replace(/<meta[^>]+http-equiv\s*=\s*["']?refresh[^>]*>/gi, '')
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<base target="_blank">
<style>
  html { color-scheme: light; }
  body { margin: 16px; background: #fff; color: #1d1c1a; font: 14px/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
  img { max-width: 100%; height: auto; }
  table { max-width: 100%; }
</style></head><body>${safe}</body></html>`
}

/**
 * One message, for reading, in the place where the list was. Closing it goes
 * back to the list. Nothing here can change or delete the message.
 */
export function Reader(props: {
  message: MailDetail
  definition: Definition
  /** Where the message is among those the filter shows, such as "3 of 23". */
  position: string | null
  /** Opens the message above this one in the list; absent at the top. */
  onNewer: (() => void) | undefined
  /** Opens the message below this one in the list; absent at the end of what is loaded. */
  onOlder: (() => void) | undefined
  onClose: () => void
}) {
  // Remembered across messages: someone who prefers plain text prefers it everywhere.
  const [plain, setPlain] = createSignal(false)
  const asked = () => enabledFields(props.definition)
  /** Null until the model has been through the message, and when it had nothing to say. */
  const answers = () => {
    const found = props.message.answers
    return found && Object.keys(found).length > 0 ? found : null
  }
  const showHtml = () => !plain() && Boolean(props.message.bodyHtml)
  const sent = () => props.message.sent
  const avatar = () => avatarOf(sent() ? null : props.message.from)
  /** The sender's address, when the From line also gives a name to show before it. */
  const address = (): string | null => props.message.from?.match(/<([^<>]+)>\s*$/)?.[1] ?? null

  /** The keyboard starts on the way back, so Return or Space closes what a key opened. */
  const focus = (button: HTMLButtonElement): void => {
    setTimeout(() => button.focus())
  }

  return (
    <article class="reader">
      <header class="toolbar">
        <button class="button button--ghost" ref={focus} onClick={() => props.onClose()}>
          <BackIcon size={16} />
          Back
        </button>
        <span class="toolbar__count">{props.position ?? ''}</span>
        <button
          class="icon-button"
          aria-label="Newer message"
          title="Newer message"
          disabled={!props.onNewer}
          onClick={() => props.onNewer?.()}
        >
          <ChevronUpIcon />
        </button>
        <button
          class="icon-button"
          aria-label="Older message"
          title="Older message"
          disabled={!props.onOlder}
          onClick={() => props.onOlder?.()}
        >
          <ChevronDownIcon />
        </button>
        <span class="toolbar__space" />
        <Show when={props.message.bodyHtml}>
          <div class="segmented" role="group" aria-label="How the message is shown">
            <button aria-pressed={showHtml() ? 'true' : 'false'} onClick={() => setPlain(false)}>
              Formatted
            </button>
            <button aria-pressed={showHtml() ? 'false' : 'true'} onClick={() => setPlain(true)}>
              Plain text
            </button>
          </div>
        </Show>
        <button
          class="icon-button"
          aria-label="Close the message"
          title="Close (Esc)"
          onClick={() => props.onClose()}
        >
          <CloseIcon />
        </button>
      </header>

      <div class="reader__scroll">
        <div class="reader__head">
          <h2 dir="auto">{props.message.subject ?? '(no subject)'}</h2>

          <div class="reader__sender">
            <span class={`avatar avatar--large avatar--${avatar().tone}`} aria-hidden="true">
              {avatar().letter}
            </span>
            <div class="reader__who">
              <span class="reader__from">
                <span class="reader__name" dir="auto">
                  {sent() ? 'You' : senderName(props.message.from)}
                </span>
                <Show when={address()}>
                  <span class="reader__address">{address()}</span>
                </Show>
              </span>
              <span class="reader__to" dir="auto">
                <Show when={props.message.to}>To {props.message.to}</Show>
                <Show when={props.message.cc}> · Cc {props.message.cc}</Show>
              </span>
            </div>
            <span class="reader__date">{formatFullDate(props.message.receivedAt)}</span>
          </div>

          <Show when={answers()}>
            {(found) => (
              <div class="reader__analysis">
                <span class="reader__label">
                  <SparkleIcon size={14} />
                  What the model noted
                </span>
                <AnswerTexts
                  fields={asked()}
                  answers={found()}
                  labelled={asked().filter((field) => field.type === 'text').length > 1}
                />
                <AnswerMarks fields={asked()} answers={found()} everything />
              </div>
            )}
          </Show>

          <Show when={props.message.attachments.length > 0}>
            <ul class="reader__files" aria-label="Attachments">
              <For each={props.message.attachments}>
                {(file) => (
                  <li title="Attachments are listed but not downloaded">
                    <PaperclipIcon size={13} />
                    {file.filename} <span>{formatBytes(file.size)}</span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>

        <Show
          when={showHtml()}
          fallback={
            <pre class="reader__text" dir="auto">
              {props.message.bodyText?.trim() || props.message.snippet || '(no text)'}
            </pre>
          }
        >
          {/* A formatted message keeps the white page it was written for, in either mode. */}
          <div class="reader__paper">
            <iframe
              class="reader__frame"
              title="Message"
              sandbox="allow-popups"
              referrerpolicy="no-referrer"
              srcdoc={frameDocument(props.message.bodyHtml ?? '')}
            />
            <p class="reader__note">Remote images are not loaded.</p>
          </div>
        </Show>
      </div>
    </article>
  )
}
