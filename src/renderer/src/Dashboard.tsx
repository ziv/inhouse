import { For } from 'solid-js'
import type { Account, InstalledModel } from '../../shared/types'
import { formatBytes } from './format'
import { ChipIcon, MailIcon } from './icons'

/** Home screen once setup is complete. For now it only confirms what is set up. */
export function Dashboard(props: {
  accounts: Account[]
  model: InstalledModel
  onDisconnect: (account: Account) => void
}) {
  return (
    <main class="home">
      <header class="home__header">
        <h1>Inhouse</h1>
      </header>

      <ul class="rows">
        <For each={props.accounts}>
          {(account) => (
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

      <p class="hint">Mail sync and analysis are not built yet, so there is nothing to read here so far.</p>
    </main>
  )
}
