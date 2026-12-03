import { createSignal, For, Match, onCleanup, Show, Switch, untrack } from 'solid-js'
import type {
  DownloadProgress,
  HardwareSummary,
  ModelOption,
  ModelRecommendations
} from '../../shared/types'
import { formatBytes, formatMemory, formatTimeLeft } from './format'
import { AlertIcon } from './icons'
import { Steps } from './Steps'

type View =
  | { name: 'checking' }
  | { name: 'choose' }
  | { name: 'downloading'; model: ModelOption }
  | { name: 'declined' }
  | { name: 'error'; message: string; canRetry: boolean }

/** Seconds of download to observe before estimating the time left. */
const ESTIMATE_AFTER_SECONDS = 3

/** Second setup step: pick a model that suits this computer and download it. */
export function ModelSetup(props: { onFinished: () => void }) {
  const [view, setView] = createSignal<View>({ name: 'checking' })
  const [recommendations, setRecommendations] = createSignal<ModelRecommendations | null>(null)
  const [selectedId, setSelectedId] = createSignal<string | null>(null)
  const [progress, setProgress] = createSignal<DownloadProgress | null>(null)
  const [secondsLeft, setSecondsLeft] = createSignal<number | null>(null)

  const selected = () => recommendations()?.options.find((option) => option.id === selectedId())
  const downloading = () => {
    const current = view()
    return current.name === 'downloading' ? current.model : undefined
  }
  const failure = () => {
    const current = view()
    return current.name === 'error' ? current : undefined
  }
  const fraction = () => {
    const current = progress()
    return current && current.totalBytes > 0 ? current.receivedBytes / current.totalBytes : 0
  }

  async function check(): Promise<void> {
    setView({ name: 'checking' })
    await inspect()
  }

  async function inspect(): Promise<void> {
    try {
      const result = await window.inhouse.getModelRecommendations()
      setRecommendations(result)
      const stillOffered = result.options.some((option) => option.id === untrack(selectedId))
      if (!stillOffered) setSelectedId(result.options[0]?.id ?? null)
      setView({ name: 'choose' })
    } catch (err) {
      setView({
        name: 'error',
        message: err instanceof Error ? err.message : 'Could not inspect this computer.',
        canRetry: false
      })
    }
  }

  // Speed is measured from the first progress report of this attempt, so bytes
  // kept from an earlier attempt do not inflate it.
  let baseline: { time: number; bytes: number } | null = null

  const stopListening = window.inhouse.onModelDownloadProgress((update) => {
    setProgress(update)
    if (update.phase !== 'downloading') {
      setSecondsLeft(null)
      return
    }
    baseline ??= { time: Date.now(), bytes: update.receivedBytes }
    const elapsed = (Date.now() - baseline.time) / 1000
    const fetched = update.receivedBytes - baseline.bytes
    if (elapsed >= ESTIMATE_AFTER_SECONDS && fetched > 0) {
      setSecondsLeft((update.totalBytes - update.receivedBytes) / (fetched / elapsed))
    }
  })

  async function download(): Promise<void> {
    const model = untrack(selected)
    if (!model) return
    baseline = null
    setProgress(null)
    setSecondsLeft(null)
    setView({ name: 'downloading', model })

    const result = await window.inhouse.downloadModel(model.id)
    if (result.ok) {
      props.onFinished()
    } else if (result.code === 'cancelled') {
      // Refresh so the option shows how much is already downloaded.
      await check()
    } else {
      setView({ name: 'error', message: result.message, canRetry: true })
    }
  }

  onCleanup(() => {
    stopListening()
    if (untrack(view).name === 'downloading') void window.inhouse.cancelModelDownload()
  })

  // The view already starts as "checking". Solid does not allow writing state
  // while a component is being set up, so the first run skips that write.
  void inspect()

  return (
    <main class="wizard">
      <section class="card card--wide">
        <Steps current={1} />

        <Switch>
          <Match when={view().name === 'checking'}>
            <h1>Checking this computer</h1>
            <div class="status">
              <span class="spinner" aria-hidden="true" />
              Looking at memory, graphics and disk space…
            </div>
          </Match>

          <Match when={view().name === 'choose' && recommendations()}>
            {(result) => (
              <>
                <h1>Choose a local model</h1>
                <p class="lead">
                  Inhouse sorts and analyzes your mail with a model that runs on this computer.
                  {result().options.length > 1
                    ? ' These two suit your hardware.'
                    : ' This one suits your hardware.'}
                </p>
                <p class="hardware">{describeHardware(result().hardware)}</p>

                <div class="models" role="radiogroup" aria-label="Model">
                  <For each={result().options}>
                    {(option) => (
                      <label class="model" data-selected={selectedId() === option.id ? 'true' : 'false'}>
                        <input
                          class="model__input"
                          type="radio"
                          name="model"
                          checked={selectedId() === option.id}
                          onChange={() => setSelectedId(option.id)}
                        />
                        <span class="model__body">
                          <span class="model__title">
                            <strong>{option.name}</strong>
                            <Show when={option.recommended}>
                              <span class="tag">Recommended</span>
                            </Show>
                          </span>
                          <span class="model__meta">
                            {option.maker} · {formatBytes(option.sizeBytes)} download ·{' '}
                            <a href={option.licenseUrl} target="_blank" rel="noreferrer">
                              {option.license}
                            </a>{' '}
                            ·{' '}
                            <a href={option.sourceUrl} target="_blank" rel="noreferrer">
                              Source
                            </a>
                          </span>
                          <span class="model__summary">{option.summary}</span>
                          <Show when={option.fit === 'tight'}>
                            <span class="model__warning">May run slowly on this computer.</span>
                          </Show>
                          <Show when={!option.enoughDisk}>
                            <span class="model__warning">
                              Not enough free disk space for this download.
                            </span>
                          </Show>
                        </span>
                      </label>
                    )}
                  </For>
                </div>

                <Show when={result().note}>
                  <p class="hint">{result().note}</p>
                </Show>
                <p class="hint">
                  The file is downloaded once from Hugging Face, checked against a known checksum,
                  and kept on this computer.
                </p>

                <div class="actions">
                  <button class="button" onClick={() => setView({ name: 'declined' })}>
                    Not now
                  </button>
                  <Show when={selected()}>
                    {(option) => (
                      <button
                        class="button button--primary"
                        disabled={!option().enoughDisk}
                        onClick={download}
                      >
                        {option().partialBytes > 0
                          ? `Resume download · ${formatBytes(option().partialBytes)} of ${formatBytes(option().sizeBytes)}`
                          : `Download · ${formatBytes(option().sizeBytes)}`}
                      </button>
                    )}
                  </Show>
                </div>
              </>
            )}
          </Match>

          <Match when={downloading()}>
            {(model) => (
              <>
                <h1>
                  {progress()?.phase === 'verifying' ? 'Checking' : 'Downloading'} {model().name}
                </h1>
                <p class="lead">
                  {progress()?.phase === 'verifying'
                    ? 'Making sure the file arrived intact.'
                    : 'You can keep using your computer. Pausing keeps what was downloaded so far.'}
                </p>

                <div
                  class="progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(fraction() * 100)}
                >
                  <div class="progress__bar" style={{ width: `${fraction() * 100}%` }} />
                </div>
                <p class="progress__text">
                  <Show when={progress()} fallback="Starting…">
                    {(current) => (
                      <>
                        <span>
                          {formatBytes(current().receivedBytes)} of{' '}
                          {formatBytes(current().totalBytes)} · {Math.floor(fraction() * 100)}%
                        </span>
                        <Show when={secondsLeft()}>
                          {(seconds) => <span>{formatTimeLeft(seconds())}</span>}
                        </Show>
                      </>
                    )}
                  </Show>
                </p>

                <div class="actions">
                  <button
                    class="button"
                    disabled={progress()?.phase === 'verifying'}
                    onClick={() => void window.inhouse.cancelModelDownload()}
                  >
                    Pause
                  </button>
                </div>
              </>
            )}
          </Match>

          <Match when={view().name === 'declined'}>
            <h1>Inhouse needs a model to work</h1>
            <p class="lead">
              Sorting and analysis all happen in the local model, so there is nothing Inhouse can
              do without one. You can download it whenever you're ready.
            </p>

            <div class="actions">
              <button class="button" onClick={() => void window.inhouse.quit()}>
                Quit Inhouse
              </button>
              <button class="button button--primary" onClick={() => setView({ name: 'choose' })}>
                Choose a model
              </button>
            </div>
          </Match>

          <Match when={failure()}>
            {(error) => (
              <>
                <span class="badge badge--danger">
                  <AlertIcon />
                </span>
                <h1>{error().canRetry ? "The download didn't finish" : 'Something went wrong'}</h1>
                <p class="lead" role="alert">
                  {error().message}
                </p>

                <div class="actions">
                  <button class="button" onClick={() => void check()}>
                    Back
                  </button>
                  <Show when={error().canRetry}>
                    <button class="button button--primary" onClick={download}>
                      Try again
                    </button>
                  </Show>
                </div>
              </>
            )}
          </Match>
        </Switch>
      </section>
    </main>
  )
}

function describeHardware(hardware: HardwareSummary): string {
  const parts = [hardware.cpuModel, `${formatMemory(hardware.memoryBytes)} memory`]
  // On Apple Silicon the graphics are part of the chip already named above.
  if (!hardware.unifiedMemory && hardware.gpuName) {
    parts.push(
      hardware.gpuMemoryBytes
        ? `${hardware.gpuName} (${formatMemory(hardware.gpuMemoryBytes)})`
        : hardware.gpuName
    )
  }
  if (hardware.freeDiskBytes !== null) {
    parts.push(`${formatBytes(hardware.freeDiskBytes)} free disk`)
  }
  return parts.join(' · ')
}
