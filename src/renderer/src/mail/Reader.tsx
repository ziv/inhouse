import { createSignal, For, Show } from 'solid-js'
import type { MailDetail } from '../../../shared/mail'
import {
  ACTION_LABELS,
  CATEGORY_LABELS,
  formatBytes,
  formatDay,
  formatFullDate,
  formatMoney,
  senderName
} from '../format'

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

/** One message, for reading. Nothing here can change or delete it. */
export function Reader(props: { message: MailDetail; onClose: () => void }) {
  // Remembered across messages: someone who prefers plain text prefers it everywhere.
  const [plain, setPlain] = createSignal(false)
  const analysis = () => props.message.analysis
  const showHtml = () => !plain() && Boolean(props.message.bodyHtml)

  return (
    <article class="reader">
      <header class="reader__header">
        <div class="reader__title">
          <h2 dir="auto">{props.message.subject ?? '(no subject)'}</h2>
          <button class="link" onClick={() => props.onClose()}>
            Close
          </button>
        </div>
        <dl class="reader__people">
          <dt>From</dt>
          <dd dir="auto">{props.message.from ?? senderName(null)}</dd>
          <Show when={props.message.to}>
            <dt>To</dt>
            <dd dir="auto">{props.message.to}</dd>
          </Show>
          <Show when={props.message.cc}>
            <dt>Cc</dt>
            <dd dir="auto">{props.message.cc}</dd>
          </Show>
          <dt>Date</dt>
          <dd>{formatFullDate(props.message.receivedAt)}</dd>
        </dl>

        <Show when={analysis()}>
          {(found) => (
            <div class="reader__analysis">
              <div class="result__tags">
                <span class="chip">{CATEGORY_LABELS[found().category]}</span>
                <Show when={ACTION_LABELS[found().action]}>
                  <span class="chip chip--action">{ACTION_LABELS[found().action]}</span>
                </Show>
                <Show when={found().importance === 'high'}>
                  <span class="chip chip--important">Important</span>
                </Show>
                <Show when={found().deadline}>
                  {(deadline) => <span class="result__fact">by {formatDay(deadline())}</span>}
                </Show>
                <Show when={found().amount !== null && found().currency}>
                  {(currency) => (
                    <span class="result__fact">{formatMoney(found().amount ?? 0, currency())}</span>
                  )}
                </Show>
              </div>
              <p dir="auto">{found().summary}</p>
            </div>
          )}
        </Show>

        <Show when={props.message.attachments.length > 0}>
          <ul class="reader__files" aria-label="Attachments">
            <For each={props.message.attachments}>
              {(file) => (
                <li title="Attachments are listed but not downloaded">
                  {file.filename} <span>{formatBytes(file.size)}</span>
                </li>
              )}
            </For>
          </ul>
        </Show>

        <Show when={props.message.bodyHtml}>
          <p class="reader__note">
            {showHtml() ? 'Remote images are not loaded. ' : ''}
            <button class="link" onClick={() => setPlain(!plain())}>
              {showHtml() ? 'Show as plain text' : 'Show formatted'}
            </button>
          </p>
        </Show>
      </header>

      <Show
        when={showHtml()}
        fallback={
          <pre class="reader__text" dir="auto">
            {props.message.bodyText?.trim() || props.message.snippet || '(no text)'}
          </pre>
        }
      >
        <iframe
          class="reader__frame"
          title="Message"
          sandbox="allow-popups"
          referrerpolicy="no-referrer"
          srcdoc={frameDocument(props.message.bodyHtml ?? '')}
        />
      </Show>
    </article>
  )
}
