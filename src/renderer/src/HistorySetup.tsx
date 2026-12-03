import { createSignal, For, Show } from 'solid-js'
import {
  DOWNLOAD_RATE_PER_MINUTE,
  SYNC_RANGES,
  type Account,
  type SyncRange
} from '../../shared/types'
import { RANGE_LABELS } from './format'
import { Steps } from './Steps'

/** Third setup step: choose how far back to download mail, then start. */
export function HistorySetup(props: { account: Account; onStarted: () => void }) {
  const [range, setRange] = createSignal<SyncRange>('month')
  const [starting, setStarting] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  async function start(): Promise<void> {
    setStarting(true)
    setError(null)
    try {
      await window.inhouse.startSync(props.account.id, range())
      props.onStarted()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the download.')
      setStarting(false)
    }
  }

  return (
    <main class="wizard">
      <section class="card card--wide">
        <Steps current={2} />

        <h1>How far back should Inhouse read?</h1>
        <p class="lead">
          Inhouse downloads the mail from <strong>{props.account.email}</strong> in this period
          and keeps it on this computer, ready to be analyzed.
        </p>

        <div class="ranges" role="radiogroup" aria-label="Period">
          <For each={SYNC_RANGES}>
            {(option) => (
              <label class="range" data-selected={range() === option ? 'true' : 'false'}>
                <input
                  class="range__input"
                  type="radio"
                  name="range"
                  checked={range() === option}
                  onChange={() => setRange(option)}
                />
                {RANGE_LABELS[option]}
              </label>
            )}
          </For>
        </div>

        <p class="hint">
          Gmail limits downloads to about {DOWNLOAD_RATE_PER_MINUTE} messages a minute, so this
          takes time: minutes for a week of mail, hours for a year, and possibly a day or more
          for everything. It runs in the background, and if you quit it carries on next time from
          where it stopped.
        </p>
        <Show when={error()}>
          <p class="hint hint--danger" role="alert">
            {error()}
          </p>
        </Show>

        <div class="actions">
          <button class="button button--primary" disabled={starting()} onClick={start}>
            Start downloading
          </button>
        </div>
      </section>
    </main>
  )
}
