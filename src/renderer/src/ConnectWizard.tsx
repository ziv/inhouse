import { createSignal, For, Match, onCleanup, Show, Switch, untrack } from 'solid-js'
import type { Account, ConnectErrorCode } from '../../shared/types'
import { AlertIcon, CheckIcon, MailIcon } from './icons'

type Step =
  | { name: 'choose' }
  | { name: 'connecting' }
  | { name: 'done'; account: Account }
  | { name: 'error'; code: ConnectErrorCode; message: string }

const STEP_LABELS = ['Provider', 'Sign in', 'Done']

export function ConnectWizard(props: {
  /** True when no mailbox is connected yet, which changes the wording. */
  isFirst: boolean
  onFinished: () => void
  /** Present only when there is something to go back to. */
  onClose?: () => void
}) {
  const [step, setStep] = createSignal<Step>({ name: 'choose' })

  const stepIndex = () => {
    const name = step().name
    return name === 'choose' ? 0 : name === 'done' ? 2 : 1
  }
  const connected = () => {
    const current = step()
    return current.name === 'done' ? current.account : undefined
  }
  const failure = () => {
    const current = step()
    return current.name === 'error' ? current : undefined
  }

  async function connect(): Promise<void> {
    setStep({ name: 'connecting' })
    const result = await window.inhouse.connectGmail()
    if (result.ok) {
      setStep({ name: 'done', account: result.account })
    } else if (result.code === 'cancelled') {
      setStep({ name: 'choose' })
    } else {
      setStep({ name: 'error', code: result.code, message: result.message })
    }
  }

  // Leaving the wizard mid-sign-in should not leave a listener waiting in the background.
  onCleanup(() => {
    if (untrack(step).name === 'connecting') void window.inhouse.cancelConnect()
  })

  return (
    <main class="wizard">
      <section class="card">
        <ol class="steps" aria-label="Progress">
          <For each={STEP_LABELS}>
            {(label, index) => (
              <li
                class="steps__item"
                data-state={
                  index() < stepIndex() ? 'complete' : index() === stepIndex() ? 'current' : 'upcoming'
                }
                aria-current={index() === stepIndex() ? 'step' : undefined}
              >
                <span class="steps__dot" />
                {label}
              </li>
            )}
          </For>
        </ol>

        <Switch>
          <Match when={step().name === 'choose'}>
            <h1>{props.isFirst ? 'Connect your first mailbox' : 'Connect another mailbox'}</h1>
            <p class="lead">
              Inhouse downloads your mail to this computer and analyzes it here with a local model.
            </p>

            <div class="providers" role="list">
              <div class="provider" role="listitem">
                <span class="provider__icon">
                  <MailIcon />
                </span>
                <span class="provider__text">
                  <strong>Gmail</strong>
                  <span>Sign in with your Google account</span>
                </span>
              </div>
            </div>
            <p class="hint">More providers will be added later.</p>

            <div class="actions">
              <Show when={props.onClose}>
                <button class="button" onClick={() => props.onClose?.()}>
                  Cancel
                </button>
              </Show>
              <button class="button button--primary" onClick={connect}>
                Continue with Gmail
              </button>
            </div>
          </Match>

          <Match when={step().name === 'connecting'}>
            <h1>Finish signing in in your browser</h1>
            <p class="lead">
              Google's sign-in page opened in your browser. Inhouse asks for read-only access to
              your mail.
            </p>

            <div class="status">
              <span class="spinner" aria-hidden="true" />
              Waiting for Google…
            </div>
            <p class="hint">
              If Google says it hasn't verified this app, choose Advanced and then continue. That
              warning appears for apps that are still in testing.
            </p>

            <div class="actions">
              <button class="button" onClick={() => void window.inhouse.cancelConnect()}>
                Cancel
              </button>
            </div>
          </Match>

          <Match when={connected()}>
            {(account) => (
              <>
                <span class="badge badge--success">
                  <CheckIcon />
                </span>
                <h1>Mailbox connected</h1>
                <p class="lead">
                  Inhouse can now read mail from <strong>{account().email}</strong>.
                </p>

                <div class="actions">
                  <button class="button button--primary" onClick={() => props.onFinished()}>
                    Continue
                  </button>
                </div>
              </>
            )}
          </Match>

          <Match when={failure()}>
            {(error) => (
              <>
                <span class="badge badge--danger">
                  <AlertIcon />
                </span>
                <h1>
                  {error().code === 'not_configured' ? 'Setup needed' : "Couldn't connect to Gmail"}
                </h1>
                <p class="lead" role="alert">
                  {error().message}
                </p>

                <div class="actions">
                  <button class="button" onClick={() => setStep({ name: 'choose' })}>
                    Back
                  </button>
                  <Show when={error().code !== 'not_configured'}>
                    <button class="button button--primary" onClick={connect}>
                      Try again
                    </button>
                  </Show>
                </div>
              </>
            )}
          </Match>
        </Switch>
      </section>
    </main>
  )
}
