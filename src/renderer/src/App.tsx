import { createSignal, Match, onCleanup, Show, Switch } from 'solid-js'
import type { Account, InstalledModel, SyncStatus } from '../../shared/types'
import { ConnectWizard } from './ConnectWizard'
import { Dashboard } from './Dashboard'
import { HistorySetup } from './HistorySetup'
import { ModelSetup } from './ModelSetup'

interface SetupState {
  accounts: Account[]
  model: InstalledModel | null
  syncs: SyncStatus[]
}

export function App() {
  // null until the first load finishes, so setup screens do not flash for people who are set up.
  const [state, setState] = createSignal<SetupState | null>(null)

  async function reload(): Promise<void> {
    const [accounts, model, syncs] = await Promise.all([
      window.inhouse.listAccounts(),
      window.inhouse.getInstalledModel(),
      window.inhouse.getSyncStatuses()
    ])
    setState({ accounts, model, syncs })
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

  void reload()

  /** The first mailbox that has no history range chosen yet. */
  const needsRange = (current: SetupState): Account | undefined =>
    current.accounts.find((account) => !current.syncs.some((s) => s.accountId === account.id))

  // Setup is three steps, each skipped once it is done: a mailbox, a model, a history range.
  return (
    <div class="app">
      <div class="titlebar" />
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
                <Dashboard
                  accounts={current().accounts}
                  model={model()}
                  syncs={current().syncs}
                  onDisconnect={disconnect}
                  onPause={(accountId) => void window.inhouse.pauseSync(accountId)}
                  onResume={(accountId) => void window.inhouse.resumeSync(accountId)}
                />
              )}
            </Match>
          </Switch>
        )}
      </Show>
    </div>
  )
}
