import { createSignal, For, onCleanup, Show, untrack } from 'solid-js'
import type { Account, SyncStatus } from '../../../shared/types'
import { formatCount, RANGE_SUMMARIES } from '../format'
import { ConfirmDialog } from './ConfirmDialog'

/** The connected mailboxes: remove one, or connect another. */
export function Mailboxes(props: {
  accounts: Account[]
  syncs: SyncStatus[]
  /** Called after a mailbox was added or removed. */
  onChanged: () => void
}) {
  const [removing, setRemoving] = createSignal<Account | null>(null)
  const [connecting, setConnecting] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  onCleanup(() => {
    if (untrack(connecting)) void window.inhouse.cancelConnect()
  })

  const describe = (account: Account): string => {
    const sync = props.syncs.find((status) => status.accountId === account.id)
    if (!sync) return 'No mail downloaded yet'
    return `${formatCount(sync.downloaded)} messages on this computer · ${RANGE_SUMMARIES[sync.range]}`
  }

  async function remove(account: Account): Promise<void> {
    setRemoving(null)
    await window.inhouse.removeAccount(account.id)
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
            <li class="library__model">
              <div class="model__body">
                <span class="model__title">
                  <strong>{account().email}</strong>
                </span>
                <span class="model__meta">Gmail · read-only access · {describe(account())}</span>
              </div>
              <div class="library__actions">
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
        together and asked the same questions.
      </p>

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
