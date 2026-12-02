import { createSignal, Show } from 'solid-js'
import type { Account } from '../../shared/types'
import { AccountsView } from './AccountsView'
import { ConnectWizard } from './ConnectWizard'

export function App() {
  // null until the first load finishes, so the wizard does not flash for people who have accounts.
  const [accounts, setAccounts] = createSignal<Account[] | null>(null)
  const [adding, setAdding] = createSignal(false)

  async function reload(): Promise<void> {
    const list = await window.inhouse.listAccounts()
    setAccounts(list)
  }

  async function closeWizard(): Promise<void> {
    await reload()
    setAdding(false)
  }

  async function remove(account: Account): Promise<void> {
    if (!confirm(`Remove ${account.email} from Inhouse?`)) return
    await window.inhouse.removeAccount(account.id)
    await reload()
  }

  void reload()

  return (
    <div class="app">
      <div class="titlebar" />
      <Show when={accounts()}>
        {(list) => (
          <Show
            when={list().length > 0 && !adding()}
            fallback={
              <ConnectWizard
                isFirst={list().length === 0}
                onFinished={closeWizard}
                onClose={list().length > 0 ? closeWizard : undefined}
              />
            }
          >
            <AccountsView accounts={list()} onAdd={() => setAdding(true)} onRemove={remove} />
          </Show>
        )}
      </Show>
    </div>
  )
}
