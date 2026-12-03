import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { AnalysisStatus, AnalyzedMessage } from '../../shared/analysis'
import type { Definition, OptionColor } from '../../shared/schema'
import {
  DOWNLOAD_RATE_PER_MINUTE,
  type Account,
  type InstalledModel,
  type SyncStatus
} from '../../shared/types'
import { AnswerMarks, AnswerTexts, fieldsById } from './Answers'
import { describeMail, formatBytes, formatCount, formatSince, formatTimeLeft, senderName } from './format'
import {
  ChartIcon,
  ChipIcon,
  DownloadIcon,
  InboxIcon,
  ListIcon,
  MailIcon,
  PauseIcon,
  PlayIcon,
  PulseIcon,
  RefreshIcon,
  SparkleIcon
} from './icons'

interface Tally {
  name: string
  total: number
  values: { name: string; count: number; color: OptionColor }[]
}

/** What is connected and how the download and the analysis of the mail are going. */
export function Dashboard(props: {
  accounts: Account[]
  model: InstalledModel
  syncs: SyncStatus[]
  analysis: AnalysisStatus
  recent: AnalyzedMessage[]
  definition: Definition
  onPause: (accountId: string) => void
  onResume: (accountId: string) => void
  /** Look for mail that arrived since the last download. */
  onCheckNew: (accountId: string) => void
  onPauseAnalysis: () => void
  onResumeAnalysis: () => void
}) {
  const syncFor = (account: Account) =>
    props.syncs.find((status) => status.accountId === account.id)

  /** The counted questions that have any answers yet, each with its values, most common first. */
  const tallies = (): Tally[] =>
    fieldsById(props.definition, props.definition.display.tallies).flatMap((field) => {
      if (field.type !== 'choice') return []
      const values = (props.analysis.tallies[field.id] ?? []).flatMap((entry) => {
        const option = field.options.find((candidate) => candidate.id === entry.optionId)
        return option ? [{ name: option.name, count: entry.count, color: option.color }] : []
      })
      const total = values.reduce((sum, entry) => sum + entry.count, 0)
      return total > 0 ? [{ name: field.name, total, values }] : []
    })

  const downloaded = (): number => props.syncs.reduce((sum, status) => sum + status.downloaded, 0)
  /** How much of the downloaded mail the model has been through, as a whole percentage. */
  const share = (): string =>
    props.analysis.total > 0
      ? `${Math.floor((props.analysis.analyzed / props.analysis.total) * 100)}% of the mail`
      : 'Nothing to analyze yet'

  return (
    <main class="panel home">
      <div class="home__inner">
        <header class="page-head">
          <span class="page-head__icon">
            <PulseIcon size={20} />
          </span>
          <div>
            <h1>Status</h1>
            <p class="lead">What is connected, and how the work on your mail is going.</p>
          </div>
        </header>

        <Show when={props.analysis.notice}>
          {(notice) => (
            <p class="notice" role="status">
              {notice()}{' '}
              <button class="link" onClick={() => void window.inhouse.dismissAnalysisNotice()}>
                Dismiss
              </button>
            </p>
          )}
        </Show>

        <dl class="stats">
          <div class="stat">
            <dt>On this computer</dt>
            <dd>
              {formatCount(downloaded())}
              <small>{downloaded() === 1 ? 'message' : 'messages'}</small>
            </dd>
          </div>
          <div class="stat">
            <dt>Analyzed</dt>
            <dd>
              {formatCount(props.analysis.analyzed)}
              <small>{share()}</small>
            </dd>
          </div>
          <div class="stat">
            <dt>Pace</dt>
            <dd>
              {props.analysis.secondsPerMessage === null
                ? '–'
                : props.analysis.secondsPerMessage.toFixed(1)}
              <small>
                {props.analysis.secondsPerMessage === null
                  ? 'measured while analyzing'
                  : 'seconds a message'}
              </small>
            </dd>
          </div>
        </dl>

        <h2 class="section">
          <ListIcon size={16} />
          Connections and progress
        </h2>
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
              </li>

              <Show when={syncFor(account)}>
                {(status) => (
                  <ProgressRow
                    label="Mail on this computer"
                    icon={<InboxIcon />}
                    view={describeSync(status())}
                    onPause={() => props.onPause(account.id)}
                    onResume={() => props.onResume(account.id)}
                    onCheck={() => props.onCheckNew(account.id)}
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

        <Show when={tallies().length > 0}>
          <h2 class="section">
            <ChartIcon size={16} />
            Answers so far
          </h2>
          <div class="tallies">
            <For each={tallies()}>
              {(tally) => (
                <section class="tally" aria-label={`Messages by ${tally.name}`}>
                  <h3 class="tally__name" dir="auto">
                    {tally.name}
                  </h3>
                  {/* One strip for the whole question, a piece for each answer. */}
                  <div class="tally__bar" aria-hidden="true">
                    <For each={tally.values}>
                      {(entry) => (
                        <span
                          class={`tally__piece tone--${entry.color}`}
                          style={{ width: `${(entry.count / tally.total) * 100}%` }}
                        />
                      )}
                    </For>
                  </div>
                  <ul class="tally__list">
                    <For each={tally.values}>
                      {(entry) => (
                        <li class={`tally__item tone--${entry.color}`}>
                          <span class="tally__dot" aria-hidden="true" />
                          <span class="tally__label" dir="auto">
                            {entry.name}
                          </span>
                          <strong>{formatCount(entry.count)}</strong>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              )}
            </For>
          </div>
        </Show>

        <Show when={props.recent.length > 0}>
          <h2 class="section">
            <SparkleIcon size={16} />
            Latest answers
          </h2>
          <ul class="results">
            <For each={props.recent}>
              {(message) => <Result message={message} definition={props.definition} />}
            </For>
          </ul>
        </Show>
      </div>
    </main>
  )
}

/** One analyzed message: what the model made of it, above where it came from. */
function Result(props: { message: AnalyzedMessage; definition: Definition }) {
  const shown = () => fieldsById(props.definition, props.definition.display.listChips)
  const summary = () =>
    fieldsById(props.definition, [props.definition.display.listSummary ?? ''])
  return (
    <li class="result">
      <p class="result__source" dir="auto">
        <strong>{senderName(props.message.from)}</strong> · {props.message.subject ?? '(no subject)'}
      </p>
      <AnswerTexts fields={summary()} answers={props.message.answers} />
      <AnswerMarks fields={shown()} answers={props.message.answers} />
    </li>
  )
}

interface SyncView {
  title: string
  detail: string
  /** 0 to 1 while content is downloading, otherwise null. */
  progress: number | null
  action: 'pause' | 'resume' | 'retry' | 'check' | null
  failed: boolean
}

/** A row for background work: what it is doing, how far along, and a way to pause it. */
function ProgressRow(props: {
  label: string
  icon: JSX.Element
  view: SyncView
  onPause: () => void
  onResume: () => void
  onCheck?: () => void
}) {
  return (
    <li class="row" data-failed={props.view.failed ? 'true' : 'false'}>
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
        <button class="button button--ghost" onClick={() => props.onPause()}>
          <PauseIcon size={16} />
          Pause
        </button>
      </Show>
      <Show when={props.view.action === 'resume' || props.view.action === 'retry'}>
        <button class="button" onClick={() => props.onResume()}>
          <Show when={props.view.action === 'retry'} fallback={<PlayIcon size={16} />}>
            <RefreshIcon size={16} />
          </Show>
          {props.view.action === 'retry' ? 'Try again' : 'Resume'}
        </button>
      </Show>
      <Show when={props.view.action === 'check'}>
        <button class="button button--ghost" onClick={() => props.onCheck?.()}>
          <DownloadIcon size={16} />
          Get new mail
        </button>
      </Show>
    </li>
  )
}

function describeSync(status: SyncStatus): SyncView {
  const period = formatSince(status.since)
  const tally = `${formatCount(status.downloaded)} of ${formatCount(status.found)} messages`

  if (status.phase === 'done') {
    return {
      title: `${formatCount(status.downloaded)} messages downloaded`,
      detail: describeMail(status),
      progress: null,
      action: 'check',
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
