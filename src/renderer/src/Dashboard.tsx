import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { AnalysisStatus, AnalyzedMessage } from '../../shared/analysis'
import {
  DOWNLOAD_RATE_PER_MINUTE,
  type Account,
  type InstalledModel,
  type SyncStatus
} from '../../shared/types'
import {
  ACTION_LABELS,
  CATEGORY_LABELS,
  formatBytes,
  formatCount,
  formatDay,
  formatMoney,
  formatTimeLeft,
  RANGE_SUMMARIES
} from './format'
import { ChipIcon, InboxIcon, ListIcon, MailIcon } from './icons'

/** Home screen once setup is complete: what is connected and how the mail download is going. */
export function Dashboard(props: {
  accounts: Account[]
  model: InstalledModel
  syncs: SyncStatus[]
  analysis: AnalysisStatus
  recent: AnalyzedMessage[]
  onDisconnect: (account: Account) => void
  onPause: (accountId: string) => void
  onResume: (accountId: string) => void
  onPauseAnalysis: () => void
  onResumeAnalysis: () => void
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
                  <ProgressRow
                    label="Mail on this computer"
                    icon={<InboxIcon />}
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

        <ProgressRow
          label="Analysis"
          icon={<ListIcon />}
          view={describeAnalysis(props.analysis)}
          onPause={props.onPauseAnalysis}
          onResume={props.onResumeAnalysis}
        />
      </ul>

      <Show when={props.analysis.categories.length > 0}>
        <ul class="tally" aria-label="Messages by category">
          <For each={props.analysis.categories}>
            {(entry) => (
              <li class="tally__item">
                {CATEGORY_LABELS[entry.category]} <strong>{formatCount(entry.count)}</strong>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Show when={props.recent.length > 0}>
        <h2 class="home__section">Latest results</h2>
        <ul class="results">
          <For each={props.recent}>{(message) => <Result message={message} />}</For>
        </ul>
      </Show>
    </main>
  )
}

/** One analyzed message: what the model made of it, above where it came from. */
function Result(props: { message: AnalyzedMessage }) {
  const action = () => ACTION_LABELS[props.message.action]
  return (
    <li class="result">
      <div class="result__tags">
        <span class="chip">{CATEGORY_LABELS[props.message.category]}</span>
        <Show when={action()}>
          <span class="chip chip--action">{action()}</span>
        </Show>
        <Show when={props.message.importance === 'high'}>
          <span class="chip chip--important">Important</span>
        </Show>
        <Show when={props.message.deadline}>
          {(deadline) => <span class="result__fact">by {formatDay(deadline())}</span>}
        </Show>
        <Show when={props.message.amount !== null && props.message.currency}>
          {(currency) => (
            <span class="result__fact">{formatMoney(props.message.amount ?? 0, currency())}</span>
          )}
        </Show>
      </div>
      {/* Mail is as often in Hebrew as in English; let each line pick its own direction. */}
      <p class="result__summary" dir="auto">
        {props.message.summary}
      </p>
      <p class="result__source" dir="auto">
        {props.message.subject ?? '(no subject)'} · {senderName(props.message.from)}
      </p>
    </li>
  )
}

/** The name part of a From header, or the address when there is no name. */
function senderName(from: string | null): string {
  if (!from) return 'unknown sender'
  const name = from.replace(/<[^>]*>/, '').replace(/"/g, '').trim()
  return name || from.replace(/[<>]/g, '').trim()
}

interface SyncView {
  title: string
  detail: string
  /** 0 to 1 while content is downloading, otherwise null. */
  progress: number | null
  action: 'pause' | 'resume' | 'retry' | null
  failed: boolean
}

/** A row for background work: what it is doing, how far along, and a way to pause it. */
function ProgressRow(props: {
  label: string
  icon: JSX.Element
  view: SyncView
  onPause: () => void
  onResume: () => void
}) {
  return (
    <li class="row">
      <span class="row__icon">{props.icon}</span>
      <span class="row__body">
        <span class={props.view.failed ? 'row__text row__text--danger' : 'row__text'}>
          <span class="row__label">{props.label}</span>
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
      detail: period,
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
          // Gmail's quota sets the pace, so the time left follows from the count.
          detail: `${tally} · ${formatTimeLeft(((status.found - status.downloaded) / DOWNLOAD_RATE_PER_MINUTE) * 60)}`,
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

function describeAnalysis(status: AnalysisStatus): SyncView {
  const left = Math.max(0, status.total - status.analyzed)
  const tally = `${formatCount(status.analyzed)} of ${formatCount(status.total)} messages`
  const quiet = { progress: null, failed: false } as const

  if (status.running) {
    const pace =
      status.secondsPerMessage === null
        ? 'starting the model…'
        : formatTimeLeft(left * status.secondsPerMessage)
    return {
      title: 'Analyzing mail',
      detail: `${tally} · ${pace}`,
      progress: status.total > 0 ? status.analyzed / status.total : 0,
      action: 'pause',
      failed: false
    }
  }
  if (status.error) {
    return {
      title: 'Analysis stopped',
      detail: status.error,
      progress: null,
      action: 'retry',
      failed: true
    }
  }
  if (status.paused) {
    return { ...quiet, title: 'Analysis paused', detail: tally, action: 'resume' }
  }
  if (status.total === 0) {
    return {
      ...quiet,
      title: 'Waiting for mail',
      detail: 'Starts by itself once messages are downloaded',
      action: null
    }
  }
  if (left === 0) {
    const unread =
      status.failed > 0 ? ` · ${formatCount(status.failed)} could not be analyzed` : ''
    return {
      ...quiet,
      title: `${formatCount(status.analyzed)} messages analyzed`,
      detail: `All downloaded mail${unread}`,
      action: null
    }
  }
  return { ...quiet, title: 'Analysis not running', detail: tally, action: 'resume' }
}
