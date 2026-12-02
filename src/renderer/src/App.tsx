import { createSignal, Match, Show, Switch } from 'solid-js'
import type { Account, InstalledModel } from '../../shared/types'
import { ConnectWizard } from './ConnectWizard'
import { Dashboard } from './Dashboard'
import { ModelSetup } from './ModelSetup'

interface SetupState {
  accounts: Account[]
  model: InstalledModel | null
}

export function App() {
  // null until the first load finishes, so setup screens do not flash for people who are set up.
  const [state, setState] = createSignal<SetupState | null>(null)

  async function reload(): Promise<void> {
    const [accounts, model] = await Promise.all([
      window.inhouse.listAccounts(),
      window.inhouse.getInstalledModel()
    ])
    setState({ accounts, model })
  }

  async function disconnect(account: Account): Promise<void> {
    if (!confirm(`Disconnect ${account.email} from Inhouse?`)) return
    await window.inhouse.removeAccount(account.id)
    await reload()
  }

  void reload()

  // Setup is two steps, each skipped once it is done: a mailbox, then a model.
  return (
    <div class="app">
      <div class="titlebar" />
      <Show when={state()}>
        {(current) => (
          <Switch fallback={<ModelSetup onFinished={reload} />}>
            <Match when={current().accounts.length === 0}>
              <ConnectWizard onFinished={reload} />
            </Match>
            <Match when={current().model}>
              {(model) => (
                <Dashboard accounts={current().accounts} model={model()} onDisconnect={disconnect} />
              )}
            </Match>
          </Switch>
        )}
      </Show>
    </div>
  )
}
