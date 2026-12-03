import { createSignal, Match, onCleanup, Show, Switch, untrack } from 'solid-js'
import type { Account, ConnectErrorCode, GoogleClientInfo } from '../../shared/types'
import { AlertIcon, CheckIcon, MailIcon } from './icons'
import { Steps } from './Steps'

/** Where the README explains how to create a Google client. */
const CLIENT_GUIDE_URL = 'https://github.com/ziv/inhouse#google-cloud-setup'

type Step =
  | { name: 'choose' }
  | { name: 'client' }
  | { name: 'connecting' }
  | { name: 'done'; account: Account }
  | { name: 'error'; code: ConnectErrorCode; message: string }

/** First setup step: connect a mailbox. */
export function ConnectWizard(props: { onFinished: () => void }) {
  const [step, setStep] = createSignal<Step>({ name: 'choose' })

  const connected = () => {
    const current = step()
    return current.name === 'done' ? current.account : undefined
  }
  const failure = () => {
    const current = step()
    return current.name === 'error' ? current : undefined
  }

  // Which Google client sign-in goes through. Null until it has been asked for.
  const [client, setClient] = createSignal<GoogleClientInfo | null>(null)
  void window.inhouse.getGoogleClient().then(setClient)

  const [clientId, setClientId] = createSignal('')
  const [clientSecret, setClientSecret] = createSignal('')
  const [clientError, setClientError] = createSignal<string | null>(null)
  const [saving, setSaving] = createSignal(false)

  function editClient(): void {
    setClientId(client()?.clientId ?? '')
    setClientSecret('')
    setClientError(null)
    setStep({ name: 'client' })
  }

  async function changeClient(change: 'save' | 'remove'): Promise<void> {
    setSaving(true)
    setClientError(null)
    const result =
      change === 'save'
        ? await window.inhouse.saveGoogleClient(clientId(), clientSecret())
        : await window.inhouse.removeGoogleClient()
    setSaving(false)
    if (!result.ok) {
      setClientError(result.message)
      return
    }
    setClient(result.info)
    setClientSecret('')
    setStep({ name: 'choose' })
  }

  async function connect(): Promise<void> {
    // A copy without a client of its own cannot sign in until one is entered.
    if (client()?.source === 'none') {
      editClient()
      return
    }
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
        <Steps current={0} />

        <Switch>
          <Match when={step().name === 'choose'}>
            <h1>Connect your mailbox</h1>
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
            <Show when={client()}>
              {(info) => (
                <p class="hint">
                  <Switch>
                    <Match when={info().source === 'own'}>
                      Sign-in goes through your own Google client.{' '}
                      <button class="link" onClick={editClient}>
                        Change
                      </button>
                    </Match>
                    <Match when={info().source === 'built-in'}>
                      <button class="link" onClick={editClient}>
                        Use your own Google client
                      </button>
                    </Match>
                    <Match when={info().source === 'none'}>
                      This copy of Inhouse has no Google client built in. You will be asked for
                      your own.
                    </Match>
                  </Switch>
                </p>
              )}
            </Show>

            <div class="actions">
              <button class="button button--primary" onClick={connect}>
                Continue with Gmail
              </button>
            </div>
          </Match>

          <Match when={step().name === 'client'}>
            <h1>Your Google client</h1>
            <p class="lead">
              Sign-in goes through a Google Cloud OAuth client of type "Desktop app". Enter the ID
              and secret of yours. They stay on this computer, and the secret is stored encrypted.
            </p>
            <p class="hint">
              <a class="link" href={CLIENT_GUIDE_URL} target="_blank" rel="noreferrer">
                How to create one
              </a>
            </p>

            <form
              class="form"
              onSubmit={(event) => {
                event.preventDefault()
                void changeClient('save')
              }}
            >
              <label class="form__row">
                <span>Client ID</span>
                <input
                  class="field"
                  type="text"
                  autocomplete="off"
                  spellcheck={false}
                  placeholder="1234567890-abc123.apps.googleusercontent.com"
                  value={clientId()}
                  onInput={(event) => setClientId(event.currentTarget.value)}
                />
              </label>
              <label class="form__row">
                <span>Client secret</span>
                <input
                  class="field"
                  type="password"
                  autocomplete="off"
                  spellcheck={false}
                  value={clientSecret()}
                  onInput={(event) => setClientSecret(event.currentTarget.value)}
                />
              </label>

              <Show when={clientError()}>
                {(message) => (
                  <p class="hint hint--danger" role="alert">
                    {message()}
                  </p>
                )}
              </Show>

              <div class="actions">
                <Show when={client()?.source === 'own'}>
                  <button
                    class="button button--quiet"
                    type="button"
                    disabled={saving()}
                    onClick={() => void changeClient('remove')}
                  >
                    {client()?.hasBuiltIn ? 'Use the built-in client' : 'Remove'}
                  </button>
                </Show>
                <button class="button" type="button" onClick={() => setStep({ name: 'choose' })}>
                  Back
                </button>
                <button
                  class="button button--primary"
                  type="submit"
                  disabled={saving() || !clientId().trim() || !clientSecret().trim()}
                >
                  Save
                </button>
              </div>
            </form>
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
                  Inhouse can now read mail from <strong>{account().email}</strong>. Next, it needs
                  a model to analyze that mail with.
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
                  <Show
                    when={error().code !== 'not_configured'}
                    fallback={
                      <button class="button button--primary" onClick={editClient}>
                        Enter Google client
                      </button>
                    }
                  >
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
