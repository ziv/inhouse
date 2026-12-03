import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { AnalysisStatus, AnalyzedMessage } from '../../shared/analysis'
import type { Definition } from '../../shared/schema'
import {
  DOWNLOAD_RATE_PER_MINUTE,
  type Account,
  type InstalledModel,
  type SyncStatus
} from '../../shared/types'
import { AnswerMarks, AnswerTexts, fieldsById } from './Answers'
import { formatBytes, formatCount, formatTimeLeft, RANGE_SUMMARIES, senderName } from './format'
import { ChipIcon, InboxIcon, ListIcon, MailIcon } from './icons'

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
  onPauseAnalysis: () => void
  onResumeAnalysis: () => void
}) {
  const syncFor = (account: Account) =>
    props.syncs.find((status) => status.accountId === account.id)

  /** The counted questions that have any answers yet, each with its values, most common first. */
  const tallies = (): { name: string; values: { name: string; count: number }[] }[] =>
    fieldsById(props.definition, props.definition.display.tallies).flatMap((field) => {
      if (field.type !== 'choice') return []
      const values = (props.analysis.tallies[field.id] ?? []).flatMap((entry) => {
        const option = field.options.find((candidate) => candidate.id === entry.optionId)
        return option ? [{ name: option.name, count: entry.count }] : []
      })
      return values.length > 0 ? [{ name: field.name, values }] : []
    })

  return (
    <main class="home">
      <header class="home__header">
        <h1>Inhouse</h1>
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

      <For each={tallies()}>
        {(tally) => (
          <ul class="tally" aria-label={`Messages by ${tally.name}`}>
            <li class="tally__name">{tally.name}</li>
            <For each={tally.values}>
              {(entry) => (
                <li class="tally__item" dir="auto">
                  {entry.name} <strong>{formatCount(entry.count)}</strong>
                </li>
              )}
            </For>
          </ul>
        )}
      </For>

      <Show when={props.recent.length > 0}>
        <h2 class="home__section">Latest results</h2>
        <ul class="results">
          <For each={props.recent}>
            {(message) => <Result message={message} definition={props.definition} />}
          </For>
        </ul>
      </Show>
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
      <AnswerMarks fields={shown()} answers={props.message.answers} />
      <AnswerTexts fields={summary()} answers={props.message.answers} />
      <p class="result__source" dir="auto">
        {props.message.subject ?? '(no subject)'} · {senderName(props.message.from)}
      </p>
    </li>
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
