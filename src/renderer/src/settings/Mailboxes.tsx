import { createSignal, For, onCleanup, Show, untrack } from 'solid-js'
import { widerRanges } from '../../../shared/range'
import {
  DOWNLOAD_RATE_PER_MINUTE,
  SYNC_RANGES,
  type Account,
  type SyncRange,
  type SyncStatus
} from '../../../shared/types'
import { describeMail, formatCount, formatDate, RANGE_LABELS } from '../format'
import { ClockIcon, DownloadIcon, TrashIcon } from '../icons'
import { ConfirmDialog } from './ConfirmDialog'

/**
 * The connected mailboxes and the mail downloaded from them: get what arrived
 * since, reach further back, disconnect one, connect another, or delete all
 * the downloaded mail.
 */
export function Mailboxes(props: {
  accounts: Account[]
  syncs: SyncStatus[]
  /** Called after a mailbox was added or removed, or the mail was deleted. */
  onChanged: () => void
}) {
  const [removing, setRemoving] = createSignal<Account | null>(null)
  /** The mailbox whose download is being extended, and the period picked for it. */
  const [extending, setExtending] = createSignal<Account | null>(null)
  const [range, setRange] = createSignal<SyncRange>('all')
  const [clearing, setClearing] = createSignal(false)
  const [connecting, setConnecting] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  onCleanup(() => {
    if (untrack(connecting)) void window.inhouse.cancelConnect()
  })

  const syncOf = (account: Account): SyncStatus | undefined =>
    props.syncs.find((status) => status.accountId === account.id)

  const describe = (account: Account): string => {
    const sync = syncOf(account)
    if (!sync) return 'No mail downloaded yet'
    const here = `${formatCount(sync.downloaded)} messages on this computer`
    if (sync.running) {
      return sync.phase === 'listing'
        ? `${here} · looking for more…`
        : `Downloading ${formatCount(sync.downloaded)} of ${formatCount(sync.found)} messages`
    }
    if (sync.phase !== 'done') {
      return `${here} · ${sync.error ? 'the download stopped' : 'the download is paused'}`
    }
    return `${here} · ${describeMail(sync)}`
  }

  /** The periods that would bring older mail than this mailbox has. */
  const older = (account: Account): SyncRange[] => {
    const sync = syncOf(account)
    return sync ? widerRanges(SYNC_RANGES, sync.since, new Date()) : []
  }

  function askHowFarBack(account: Account): void {
    setRange(older(account)[0] ?? 'all')
    setExtending(account)
  }

  async function extend(account: Account): Promise<void> {
    setExtending(null)
    setError(null)
    try {
      await window.inhouse.startSync(account.id, range())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the download.')
    }
  }

  async function remove(account: Account): Promise<void> {
    setRemoving(null)
    await window.inhouse.removeAccount(account.id)
    props.onChanged()
  }

  async function clear(): Promise<void> {
    setClearing(false)
    await window.inhouse.clearMail()
    props.onChanged()
  }

  async function connect(): Promise<void> {
    setError(null)
    setConnecting(true)
    const result = await window.inhouse.connectGmail()
    setConnecting(false)
    if (result.ok) props.onChanged()
    else if (result.code !== 'cancelled') setError(result.message)
  }

  return (
    <div class="editor">
      <ul class="library">
        <For each={props.accounts} keyed={(account) => account.id}>
          {(account) => (
            <li class="library__model library__model--mailbox">
              <div class="model__body">
                <span class="model__title">
                  <strong>{account().email}</strong>
                </span>
                <span class="model__meta">Gmail · read-only access · {describe(account())}</span>
              </div>
              <div class="library__actions library__actions--row">
                <button
                  class="button"
                  disabled={syncOf(account())?.running === true || syncOf(account())?.needsSignIn}
                  title="Download the mail that arrived since the last download"
                  onClick={() => void window.inhouse.checkNewMail(account().id)}
                >
                  <DownloadIcon size={16} />
                  {syncOf(account())?.phase === 'done' || syncOf(account())?.running
                    ? 'Get new mail'
                    : 'Continue the download'}
                </button>
                <button
                  class="button"
                  disabled={syncOf(account())?.running === true || older(account()).length === 0}
                  title={
                    syncOf(account())?.since === null
                      ? 'All the mail of this mailbox is downloaded already'
                      : 'Download mail from further back'
                  }
                  onClick={() => askHowFarBack(account())}
                >
                  <ClockIcon size={16} />
                  Get older mail
                </button>
                <button class="button button--quiet" onClick={() => setRemoving(account())}>
                  Disconnect
                </button>
              </div>
            </li>
          )}
        </For>
      </ul>

      <div class="editor__actions">
        <Show
          when={!connecting()}
          fallback={
            <>
              <span class="status">
                <span class="spinner" aria-hidden="true" />
                Waiting for you to sign in in your browser…
              </span>
              <button class="button" onClick={() => void window.inhouse.cancelConnect()}>
                Cancel
              </button>
            </>
          }
        >
          <button class="button" onClick={() => void connect()}>
            Connect another Gmail mailbox
          </button>
        </Show>
      </div>
      <Show when={error()}>
        {(message) => (
          <p class="hint hint--danger" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <p class="hint">
        After signing in you choose how far back to download. Mail from every mailbox is shown
        together and asked the same questions. New mail is downloaded when you ask for it, here
        or with the button above the list of mail.
      </p>

      <fieldset class="editor__group">
        <legend>Downloaded mail</legend>
        <p class="hint">
          Deletes every downloaded message and every answer about it from this computer, for all
          mailboxes. The mailboxes stay connected, and your questions, the model and Gmail itself
          are not touched.
        </p>
        <button class="button button--quiet" onClick={() => setClearing(true)}>
          <TrashIcon size={16} />
          Delete all downloaded mail
        </button>
      </fieldset>

      <Show when={extending()}>
        {(account) => (
          <ConfirmDialog
            title={`Get older mail from ${account().email}`}
            confirm="Start downloading"
            tone="primary"
            onCancel={() => setExtending(null)}
            onConfirm={() => void extend(account())}
          >
            <p>
              Inhouse has this mailbox's mail from {formatDate(syncOf(account())?.since ?? 0)} on.
              Choose how far back to go. The mail already here is kept and is not downloaded
              again.
            </p>
            <div class="ranges ranges--dialog" role="radiogroup" aria-label="Period">
              <For each={older(account())}>
                {(option) => (
                  <label class="range" data-selected={range() === option ? 'true' : 'false'}>
                    <input
                      class="range__input"
                      type="radio"
                      name="older-range"
                      checked={range() === option}
                      onChange={() => setRange(option)}
                    />
                    {RANGE_LABELS[option]}
                  </label>
                )}
              </For>
            </div>
            <p>
              Gmail limits downloads to about {DOWNLOAD_RATE_PER_MINUTE} messages a minute. The
              download runs in the background and can be paused on the Status screen.
            </p>
          </ConfirmDialog>
        )}
      </Show>

      <Show when={clearing()}>
        <ConfirmDialog
          title="Delete all downloaded mail?"
          confirm="Delete all mail on this computer"
          onCancel={() => setClearing(false)}
          onConfirm={() => void clear()}
        >
          <p>
            Every message downloaded to this computer and every answer the model gave about it is
            deleted, for all mailboxes. This cannot be undone here; the mail itself stays in Gmail
            and can be downloaded again.
          </p>
          <p>
            The mailboxes stay connected and your questions and the model are kept. Inhouse then
            asks again how far back to read.
          </p>
        </ConfirmDialog>
      </Show>

      <Show when={removing()}>
        {(account) => (
          <ConfirmDialog
            title={`Disconnect ${account().email}?`}
            confirm="Disconnect and delete its mail"
            onCancel={() => setRemoving(null)}
            onConfirm={() => void remove(account())}
          >
            <p>
              Its downloaded mail and the answers about it are deleted from this computer, and
              Inhouse's access to the mailbox is withdrawn. Nothing changes in Gmail itself.
            </p>
            <Show when={props.accounts.length === 1}>
              <p>This is the only mailbox, so Inhouse goes back to its first screen.</p>
            </Show>
          </ConfirmDialog>
        )}
      </Show>
    </div>
  )
}
