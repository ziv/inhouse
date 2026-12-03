import { createSignal, For, Match, onCleanup, Show, Switch } from 'solid-js'
import type { AnalysisStatus, AnalyzedMessage } from '../../shared/analysis'
import type { Definition } from '../../shared/schema'
import type { Account, InstalledModel, SyncStatus } from '../../shared/types'
import { ConnectWizard } from './ConnectWizard'
import { Dashboard } from './Dashboard'
import { HistorySetup } from './HistorySetup'
import { MailScreen } from './mail/MailScreen'
import { ModelSetup } from './ModelSetup'
import { Settings } from './settings/Settings'

type Screen = 'mail' | 'status' | 'settings'
const SCREENS: readonly { id: Screen; name: string }[] = [
  { id: 'mail', name: 'Mail' },
  { id: 'status', name: 'Status' },
  { id: 'settings', name: 'Settings' }
]

interface SetupState {
  accounts: Account[]
  model: InstalledModel | null
  syncs: SyncStatus[]
  analysis: AnalysisStatus
  /** The latest answers from the model, newest first. */
  recent: AnalyzedMessage[]
  /** What the model is asked; everything that shows answers is built from it. */
  definition: Definition
}

export function App() {
  // null until the first load finishes, so setup screens do not flash for people who are set up.
  const [state, setState] = createSignal<SetupState | null>(null)

  /** Which of the screens of a set-up app is showing. */
  const [screen, setScreen] = createSignal<Screen>('mail')

  async function reload(): Promise<void> {
    const [accounts, model, syncs, analysis, recent, definition] = await Promise.all([
      window.inhouse.listAccounts(),
      window.inhouse.getInstalledModel(),
      window.inhouse.getSyncStatuses(),
      window.inhouse.getAnalysisStatus(),
      window.inhouse.getRecentAnalyses(),
      window.inhouse.getDefinition()
    ])
    // With no mailbox left, setup starts over; afterwards the app opens on the mail again.
    if (accounts.length === 0) setScreen('mail')
    setState((current) => ({
      accounts,
      model,
      syncs,
      analysis,
      recent,
      // Kept as it is while unchanged, so screens built from it are not rebuilt.
      definition:
        current && JSON.stringify(current.definition) === JSON.stringify(definition)
          ? current.definition
          : definition
    }))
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

  // Saved questions take effect everywhere at once.
  const stopWatching = window.inhouse.onDefinitionChanged((definition) => {
    setState((current) => (current ? { ...current, definition } : current))
  })
  onCleanup(stopWatching)

  void reload()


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
            <For each={SCREENS}>
              {(item) => (
                <button
                  class="tabs__tab"
                  aria-current={screen() === item.id ? 'page' : undefined}
                  onClick={() => setScreen(item.id)}
                >
                  {item.name}
                </button>
              )}
            </For>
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
                <>
                  {/* Mail and Settings stay as they were left while another screen shows. */}
                  <div class="screen" hidden={screen() !== 'mail'}>
                    {/* Built anew when the questions change: filters and chips follow them. */}
                    <Show when={current().definition} keyed>
                      {(definition) => <MailScreen definition={definition} />}
                    </Show>
                  </div>
                  <Show when={screen() === 'status'}>
                    <Dashboard
                      accounts={current().accounts}
                      model={model()}
                      syncs={current().syncs}
                      analysis={current().analysis}
                      recent={current().recent}
                      definition={current().definition}
                      onPause={(accountId) => void window.inhouse.pauseSync(accountId)}
                      onResume={(accountId) => void window.inhouse.resumeSync(accountId)}
                      onPauseAnalysis={() => void window.inhouse.pauseAnalysis()}
                      onResumeAnalysis={() => void window.inhouse.resumeAnalysis()}
                    />
                  </Show>
                  <div class="screen" hidden={screen() !== 'settings'}>
                    <Settings
                      definition={current().definition}
                      analysis={current().analysis}
                      accounts={current().accounts}
                      syncs={current().syncs}
                      onChanged={() => void reload()}
                    />
                  </div>
                </>
              )}
            </Match>
          </Switch>
        )}
      </Show>
    </div>
  )
}
