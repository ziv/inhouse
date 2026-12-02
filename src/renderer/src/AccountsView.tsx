import { For } from 'solid-js'
import type { Account } from '../../shared/types'
import { MailIcon } from './icons'

/** Placeholder home screen until the inbox exists: shows what is connected. */
export function AccountsView(props: {
  accounts: Account[]
  onAdd: () => void
  onRemove: (account: Account) => void
}) {
  return (
    <main class="home">
      <header class="home__header">
        <h1>Mailboxes</h1>
        <button class="button button--primary" onClick={() => props.onAdd()}>
          Add mailbox
        </button>
      </header>

      <ul class="accounts">
        <For each={props.accounts}>
          {(account) => (
            <li class="account">
              <span class="provider__icon">
                <MailIcon />
              </span>
              <span class="provider__text">
                <strong>{account.email}</strong>
                <span>Gmail · read-only</span>
              </span>
              <button class="button button--quiet" onClick={() => props.onRemove(account)}>
                Remove
              </button>
            </li>
          )}
        </For>
      </ul>

      <p class="hint">Mail sync is not built yet, so there is nothing to read here so far.</p>
    </main>
  )
}
