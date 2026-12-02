import { For, Show } from 'solid-js'
import type { Account, InstalledModel, SyncStatus } from '../../shared/types'
import { formatBytes, formatCount, RANGE_SUMMARIES } from './format'
import { ChipIcon, InboxIcon, MailIcon } from './icons'

/** Home screen once setup is complete: what is connected and how the mail download is going. */
export function Dashboard(props: {
  accounts: Account[]
  model: InstalledModel
  syncs: SyncStatus[]
  onDisconnect: (account: Account) => void
  onPause: (accountId: string) => void
  onResume: (accountId: string) => void
}) {
  const syncFor = (account: Account) =>
    props.syncs.find((status) => status.accountId === account.id)

  return (
    <main class="home">
      <header class="home__header">
        <h1>Inhouse</h1>
      </header>

      <ul class="rows">
        <For each={props.accounts}>
          {(account) => (
            <>
              <li class="row">
                <span class="row__icon">
                  <MailIcon />
                </span>
                <span class="row__text">
                  <span class="row__label">Connected to Gmail</span>
                  <strong>{account.email}</strong>
                  <span>Read-only access</span>
                </span>
                <button class="button button--quiet" onClick={() => props.onDisconnect(account)}>
                  Disconnect
                </button>
              </li>

              <Show when={syncFor(account)}>
                {(status) => (
                  <SyncRow
                    view={describeSync(status())}
                    onPause={() => props.onPause(account.id)}
                    onResume={() => props.onResume(account.id)}
                  />
                )}
              </Show>
            </>
          )}
        </For>

        <li class="row">
          <span class="row__icon">
            <ChipIcon />
          </span>
          <span class="row__text">
            <span class="row__label">Local model</span>
            <strong>{props.model.name}</strong>
            <span>
              {props.model.maker} · {formatBytes(props.model.sizeBytes)} · stored on this computer
            </span>
          </span>
        </li>
      </ul>

      <p class="hint">Analysis of the downloaded mail is not built yet.</p>
    </main>
  )
}

interface SyncView {
  title: string
  detail: string
  /** 0 to 1 while content is downloading, otherwise null. */
  progress: number | null
  action: 'pause' | 'resume' | 'retry' | null
  failed: boolean
}

function SyncRow(props: { view: SyncView; onPause: () => void; onResume: () => void }) {
  return (
    <li class="row">
      <span class="row__icon">
        <InboxIcon />
      </span>
      <span class="row__body">
        <span class={props.view.failed ? 'row__text row__text--danger' : 'row__text'}>
          <span class="row__label">Mail on this computer</span>
          <strong>{props.view.title}</strong>
          <span>{props.view.detail}</span>
        </span>
        <Show when={props.view.progress !== null}>
          <div
            class="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((props.view.progress ?? 0) * 100)}
          >
            <div class="progress__bar" style={{ width: `${(props.view.progress ?? 0) * 100}%` }} />
          </div>
        </Show>
      </span>
      <Show when={props.view.action === 'pause'}>
        <button class="button button--quiet" onClick={() => props.onPause()}>
          Pause
        </button>
      </Show>
      <Show when={props.view.action === 'resume' || props.view.action === 'retry'}>
        <button class="button" onClick={() => props.onResume()}>
          {props.view.action === 'retry' ? 'Try again' : 'Resume'}
        </button>
      </Show>
    </li>
  )
}

function describeSync(status: SyncStatus): SyncView {
  const period = RANGE_SUMMARIES[status.range]
  const tally = `${formatCount(status.downloaded)} of ${formatCount(status.found)} messages`

  if (status.phase === 'done') {
    return {
      title: `${formatCount(status.downloaded)} messages downloaded`,
      detail: `${period} · waiting to be analyzed`,
      progress: null,
      action: null,
      failed: false
    }
  }
  if (status.running) {
    return status.phase === 'listing'
      ? {
          title: 'Finding messages…',
          detail: `${formatCount(status.found)} found so far · ${period}`,
          progress: null,
          action: 'pause',
          failed: false
        }
      : {
          title: 'Downloading mail',
          detail: `${tally} · ${period}`,
          progress: status.found > 0 ? status.downloaded / status.found : 0,
          action: 'pause',
          failed: false
        }
  }
  if (status.error) {
    return {
      title: 'Download stopped',
      detail: status.error,
      progress: null,
      // Trying again cannot help when Google no longer accepts the sign-in.
      action: status.needsSignIn ? null : 'retry',
      failed: true
    }
  }
  return {
    title: status.paused ? 'Download paused' : 'Download not running',
    detail: status.phase === 'listing' ? `${formatCount(status.found)} found so far` : tally,
    progress: null,
    action: 'resume',
    failed: false
  }
}
