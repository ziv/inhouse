import { createSignal, For, onCleanup, Show, untrack } from 'solid-js'
import type { DownloadProgress, LibraryModel, ModelLibrary } from '../../../shared/types'
import { formatBytes, formatCount } from '../format'
import { ConfirmDialog } from './ConfirmDialog'

/**
 * Every model in the built-in list: which is in use, which are downloaded,
 * and a way to get, switch to or delete one.
 */
export function Models(props: {
  /** Messages that have answers now; switching models deletes them. */
  analyzed: number
  /** Called after the model in use changed. */
  onChanged: () => void
}) {
  const [library, setLibrary] = createSignal<ModelLibrary | null>(null)
  const [progress, setProgress] = createSignal<DownloadProgress | null>(null)
  /** Id of the model being downloaded. */
  const [downloading, setDownloading] = createSignal<string | null>(null)
  const [error, setError] = createSignal<string | null>(null)
  /** The model a switch is being confirmed for. */
  const [switchTo, setSwitchTo] = createSignal<LibraryModel | null>(null)
  /** The model whose file is about to be deleted. */
  const [deleting, setDeleting] = createSignal<LibraryModel | null>(null)

  async function refresh(): Promise<void> {
    setLibrary(await window.inhouse.listModels())
  }
  void refresh()

  const stopListening = window.inhouse.onModelDownloadProgress(setProgress)
  onCleanup(() => {
    stopListening()
    // Leaving the screen pauses a download; what was fetched is kept.
    if (untrack(downloading) !== null) void window.inhouse.cancelModelDownload()
  })

  async function download(model: LibraryModel): Promise<void> {
    setError(null)
    setProgress(null)
    setDownloading(model.id)
    const result = await window.inhouse.downloadModel(model.id)
    setDownloading(null)
    if (!result.ok && result.code !== 'cancelled') setError(result.message)
    await refresh()
    if (result.ok) props.onChanged()
  }

  async function use(model: LibraryModel, confirmed: boolean): Promise<void> {
    setError(null)
    const result = await window.inhouse.useModel(model.id, confirmed)
    if (!result.ok && result.reason === 'needs_confirmation') {
      setSwitchTo(model)
      return
    }
    setSwitchTo(null)
    if (!result.ok) setError(result.message)
    await refresh()
    props.onChanged()
  }

  async function remove(model: LibraryModel): Promise<void> {
    setDeleting(null)
    const result = await window.inhouse.deleteModel(model.id)
    if (!result.ok) setError(result.message)
    await refresh()
  }

  const fraction = (): number => {
    const current = progress()
    return current && current.totalBytes > 0 ? current.receivedBytes / current.totalBytes : 0
  }
  const state = (model: LibraryModel): string =>
    model.active
      ? 'In use'
      : model.installed
        ? 'Downloaded'
        : model.partialBytes > 0
          ? `${formatBytes(model.partialBytes)} of ${formatBytes(model.sizeBytes)} downloaded`
          : 'Not downloaded'

  return (
    <Show when={library()} fallback={<p class="settings__empty">Checking this computer…</p>}>
      {(found) => (
        <div class="editor">
          <p class="lead">
            One model is in use at a time. Answers are kept per model: switching to another one
            deletes every answer given so far, and the mail is analyzed again.
          </p>
          <Show when={error()}>
            {(message) => (
              <p class="hint hint--danger" role="alert">
                {message()}
              </p>
            )}
          </Show>

          <ul class="library">
            <For each={found().models} keyed={(model) => model.id}>
              {(model) => (
                <li class="library__model" data-active={model().active ? 'true' : 'false'}>
                  <div class="model__body">
                    <span class="model__title">
                      <strong>{model().name}</strong>
                      <Show when={model().active}>
                        <span class="tag">In use</span>
                      </Show>
                      <Show when={model().recommended && !model().active}>
                        <span class="tag">Suits this computer best</span>
                      </Show>
                    </span>
                    <span class="model__meta">
                      {model().maker} · {formatBytes(model().sizeBytes)} · {state(model())} ·{' '}
                      <a href={model().licenseUrl} target="_blank" rel="noreferrer">
                        {model().license}
                      </a>{' '}
                      ·{' '}
                      <a href={model().sourceUrl} target="_blank" rel="noreferrer">
                        Source
                      </a>
                    </span>
                    <span class="model__summary">{model().summary}</span>
                    <Show when={model().fit === 'tight'}>
                      <span class="model__warning">May run slowly on this computer.</span>
                    </Show>
                    <Show when={downloading() === model().id}>
                      <div
                        class="progress"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(fraction() * 100)}
                      >
                        <div class="progress__bar" style={{ width: `${fraction() * 100}%` }} />
                      </div>
                      <span class="model__meta">
                        {progress()?.phase === 'verifying'
                          ? 'Checking the file…'
                          : `${formatBytes(progress()?.receivedBytes ?? 0)} of ${formatBytes(model().sizeBytes)}`}
                      </span>
                    </Show>
                  </div>
                  <div class="library__actions">
                    <Show when={downloading() === model().id}>
                      <button
                        class="button"
                        disabled={progress()?.phase === 'verifying'}
                        onClick={() => void window.inhouse.cancelModelDownload()}
                      >
                        Pause
                      </button>
                    </Show>
                    <Show when={!model().installed && downloading() === null}>
                      <button
                        class="button"
                        disabled={!model().enoughDisk}
                        title={model().enoughDisk ? undefined : 'Not enough free disk space'}
                        onClick={() => void download(model())}
                      >
                        {model().partialBytes > 0 ? 'Resume download' : 'Download'}
                      </button>
                    </Show>
                    <Show when={model().installed && !model().active}>
                      <button class="button" onClick={() => void use(model(), false)}>
                        Use this model
                      </button>
                    </Show>
                    <Show
                      when={
                        !model().active &&
                        downloading() !== model().id &&
                        (model().installed || model().partialBytes > 0)
                      }
                    >
                      <button class="button button--quiet" onClick={() => setDeleting(model())}>
                        Delete file
                      </button>
                    </Show>
                  </div>
                </li>
              )}
            </For>
          </ul>
          <p class="hint">
            Files come from Hugging Face, are checked against a known checksum, and stay on this
            computer.
          </p>

          <Show when={switchTo()}>
            {(model) => (
              <ConfirmDialog
                title={`Switch to ${model().name}?`}
                confirm="Delete answers and switch"
                onCancel={() => setSwitchTo(null)}
                onConfirm={() => void use(model(), true)}
              >
                <p>
                  Another model answers differently, so the answers for all{' '}
                  <strong>{formatCount(props.analyzed)}</strong> analyzed messages will be deleted
                  and the mail analyzed again from the start. This cannot be undone.
                </p>
              </ConfirmDialog>
            )}
          </Show>
          <Show when={deleting()}>
            {(model) => (
              <ConfirmDialog
                title={`Delete the file of ${model().name}?`}
                confirm="Delete file"
                onCancel={() => setDeleting(null)}
                onConfirm={() => void remove(model())}
              >
                <p>
                  This frees {formatBytes(model().installed ? model().sizeBytes : model().partialBytes)}.
                  The model can be downloaded again later.
                </p>
              </ConfirmDialog>
            )}
          </Show>
        </div>
      )}
    </Show>
  )
}
