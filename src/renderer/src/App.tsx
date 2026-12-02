import { createSignal, Match, onCleanup, Show, Switch } from 'solid-js'
import type { AnalysisStatus, AnalyzedMessage } from '../../shared/analysis'
import type { Account, InstalledModel, SyncStatus } from '../../shared/types'
import { ConnectWizard } from './ConnectWizard'
import { Dashboard } from './Dashboard'
import { HistorySetup } from './HistorySetup'
import { MailScreen } from './mail/MailScreen'
import { ModelSetup } from './ModelSetup'

interface SetupState {
  accounts: Account[]
  model: InstalledModel | null
  syncs: SyncStatus[]
  analysis: AnalysisStatus
  /** The latest answers from the model, newest first. */
  recent: AnalyzedMessage[]
}

export function App() {
  // null until the first load finishes, so setup screens do not flash for people who are set up.
  const [state, setState] = createSignal<SetupState | null>(null)

  async function reload(): Promise<void> {
    const [accounts, model, syncs, analysis, recent] = await Promise.all([
      window.inhouse.listAccounts(),
      window.inhouse.getInstalledModel(),
      window.inhouse.getSyncStatuses(),
      window.inhouse.getAnalysisStatus(),
      window.inhouse.getRecentAnalyses()
    ])
    setState({ accounts, model, syncs, analysis, recent })
  }

  async function disconnect(account: Account): Promise<void> {
    const warning = `Disconnect ${account.email} from Inhouse? Its downloaded mail will be deleted from this computer.`
    if (!confirm(warning)) return
    await window.inhouse.removeAccount(account.id)
    await reload()
  }

  // Download progress arrives as events; fold each one into the list.
  const stopListening = window.inhouse.onSyncProgress((status) => {
    setState((current) =>
      current
        ? {
            ...current,
            syncs: [...current.syncs.filter((s) => s.accountId !== status.accountId), status]
          }
        : current
    )
  })
  onCleanup(stopListening)

  // Each step of the analysis brings new answers, so fetch the latest ones with it.
  const stopFollowing = window.inhouse.onAnalysisProgress((analysis) => {
    setState((current) => (current ? { ...current, analysis } : current))
    void window.inhouse.getRecentAnalyses().then((recent) => {
      setState((current) => (current ? { ...current, recent } : current))
    })
  })
  onCleanup(stopFollowing)

  void reload()

  /** Which of the two screens of a set-up app is showing. */
  const [screen, setScreen] = createSignal<'mail' | 'status'>('mail')

  /** Setup is finished: there is a mailbox, a model, and a range for every mailbox. */
  const ready = (): boolean => {
    const current = state()
    return Boolean(
      current && current.accounts.length > 0 && current.model && !needsRange(current)
    )
  }

  /** The first mailbox that has no history range chosen yet. */
  const needsRange = (current: SetupState): Account | undefined =>
    current.accounts.find((account) => !current.syncs.some((s) => s.accountId === account.id))

  // Setup is three steps, each skipped once it is done: a mailbox, a model, a history range.
  return (
    <div class="app">
      <div class="titlebar">
        <Show when={ready()}>
          <nav class="tabs" aria-label="Screens">
            <button
              class="tabs__tab"
              aria-current={screen() === 'mail' ? 'page' : undefined}
              onClick={() => setScreen('mail')}
            >
              Mail
            </button>
            <button
              class="tabs__tab"
              aria-current={screen() === 'status' ? 'page' : undefined}
              onClick={() => setScreen('status')}
            >
              Status
            </button>
          </nav>
        </Show>
      </div>
      <Show when={state()}>
        {(current) => (
          <Switch>
            <Match when={current().accounts.length === 0}>
              <ConnectWizard onFinished={reload} />
            </Match>
            <Match when={!current().model}>
              <ModelSetup onFinished={reload} />
            </Match>
            <Match when={needsRange(current())}>
              {(account) => <HistorySetup account={account()} onStarted={reload} />}
            </Match>
            <Match when={current().model}>
              {(model) => (
                <Show when={screen() === 'status'} fallback={<MailScreen />}>
                <Dashboard
                  accounts={current().accounts}
                  model={model()}
                  syncs={current().syncs}
                  analysis={current().analysis}
                  recent={current().recent}
                  onDisconnect={disconnect}
                  onPause={(accountId) => void window.inhouse.pauseSync(accountId)}
                  onResume={(accountId) => void window.inhouse.resumeSync(accountId)}
                  onPauseAnalysis={() => void window.inhouse.pauseAnalysis()}
                  onResumeAnalysis={() => void window.inhouse.resumeAnalysis()}
                />
                </Show>
              )}
            </Match>
          </Switch>
        )}
      </Show>
    </div>
  )
}
