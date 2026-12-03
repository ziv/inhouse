import { createSignal, For, Match, Show, Switch, untrack } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { AnalysisStatus } from '../../../shared/analysis'
import { DEFAULT_DEFINITION } from '../../../shared/default-definition'
import {
  changesAnswers,
  estimateCost,
  estimateSeconds,
  validateDefinition,
  type Definition,
  type DefinitionError
} from '../../../shared/schema'
import type { Account, SyncStatus } from '../../../shared/types'
import { formatCount, formatDuration } from '../format'
import {
  ChatIcon,
  ChipIcon,
  DownloadIcon,
  FileIcon,
  FlaskIcon,
  InboxIcon,
  ListIcon,
  PaletteIcon,
  RefreshIcon,
  UploadIcon
} from '../icons'
import { Appearance } from './Appearance'
import { ConfirmDialog } from './ConfirmDialog'
import { Conversation } from './Conversation'
import { Mailboxes } from './Mailboxes'
import { Models } from './Models'
import { PromptSection } from './PromptSection'
import { Questions } from './Questions'
import { TrySection } from './TrySection'

type SectionId = 'questions' | 'prompt' | 'try' | 'conversation' | 'model' | 'mailboxes' | 'appearance'

const SECTIONS: readonly { id: SectionId; name: string; about: string; icon: (size: number) => JSX.Element }[] = [
  { id: 'questions', name: 'Questions', about: 'What the model is asked about every message, and how each question is answered.', icon: (size) => <ListIcon size={size} /> },
  { id: 'prompt', name: 'Prompt', about: 'The instructions around the questions, and how much of a message the model reads.', icon: (size) => <FileIcon size={size} /> },
  { id: 'try', name: 'Try it', about: 'See what the questions give on real messages before saving them.', icon: (size) => <FlaskIcon size={size} /> },
  { id: 'conversation', name: 'Conversation', about: 'How questions you ask about the mail are answered.', icon: (size) => <ChatIcon size={size} /> },
  { id: 'model', name: 'Model', about: 'The local model that reads the mail.', icon: (size) => <ChipIcon size={size} /> },
  { id: 'mailboxes', name: 'Mailboxes', about: 'The mailboxes Inhouse reads.', icon: (size) => <InboxIcon size={size} /> },
  { id: 'appearance', name: 'Appearance', about: 'Light or dark, and the colour of the window.', icon: (size) => <PaletteIcon size={size} /> }
]

/** The sections that edit the questions, which share one draft and one Save. */
const EDITING: readonly SectionId[] = ['questions', 'prompt', 'try']

/**
 * Everything that can be changed. The questions and the prompt are edited as
 * a draft: nothing takes effect until Save, and Save says beforehand whether
 * it keeps the answers given so far or deletes all of them.
 */
export function Settings(props: {
  definition: Definition
  analysis: AnalysisStatus
  accounts: Account[]
  syncs: SyncStatus[]
  /** Called after a mailbox or the model changed. */
  onChanged: () => void
}) {
  const [section, setSection] = createSignal<SectionId>('questions')
  // The questions in use, as last loaded or saved here.
  const [saved, setSaved] = createSignal<Definition>(untrack(() => props.definition))
  const [draft, setDraft] = createSignal<Definition>(structuredClone(untrack(() => props.definition)))
  const [selected, setSelected] = createSignal<string | null>(
    untrack(() => props.definition.fields[0]?.id ?? null)
  )
  const [confirming, setConfirming] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [message, setMessage] = createSignal<{ text: string; failed: boolean } | null>(null)

  const checked = () => validateDefinition(draft())
  /** The draft as it would be stored, or null while something in it is wrong. */
  const tidy = (): Definition | null => {
    const result = checked()
    return result.ok ? result.definition : null
  }
  const errors = (): DefinitionError[] => {
    const result = checked()
    return result.ok ? [] : result.errors
  }
  // Both sides go through the same tidying, so only real differences count.
  const savedForm = (): string => {
    const result = validateDefinition(saved())
    return JSON.stringify(result.ok ? result.definition : saved())
  }
  const dirty = (): boolean => {
    const next = tidy()
    return next === null || JSON.stringify(next) !== savedForm()
  }
  /** Saving alters what the model is asked, so every answer goes. */
  const deletes = (): boolean => {
    const next = tidy()
    return next !== null && changesAnswers(saved(), next)
  }

  /**
   * Seconds a message would take with the draft. The estimate is put next to
   * the speed measured on this computer when there is one.
   */
  const secondsEach = (): number | null => {
    const next = tidy()
    if (!next) return null
    const estimate = estimateSeconds(estimateCost(next))
    const measured = props.analysis.secondsPerMessage
    if (measured === null) return estimate
    return measured * (estimate / estimateSeconds(estimateCost(saved())))
  }
  const costLine = (): string | null => {
    const next = tidy()
    const seconds = secondsEach()
    if (!next || seconds === null) return null
    const cost = estimateCost(next)
    const all =
      props.analysis.total > 0
        ? `, so ${formatDuration(seconds * props.analysis.total)} for the ${formatCount(props.analysis.total)} messages downloaded`
        : ''
    return `For each message the model reads about ${formatCount(cost.readTokens)} tokens and writes about ${formatCount(cost.writeTokens)}: roughly ${seconds.toFixed(1)} seconds on this computer${all}.`
  }

  function change(next: Definition): void {
    setDraft(next)
    setMessage(null)
  }

  function discard(): void {
    const current = saved()
    setDraft(structuredClone(current))
    setSelected(current.fields[0]?.id ?? null)
    setMessage(null)
  }

  async function save(confirmed: boolean): Promise<void> {
    const next = tidy()
    if (!next || saving()) return
    if (!confirmed && deletes() && props.analysis.analyzed > 0) {
      setConfirming(true)
      return
    }
    setConfirming(false)
    setSaving(true)
    try {
      const result = await window.inhouse.saveDefinition(next, confirmed)
      if (result.ok) {
        setSaved(result.definition)
        setDraft(structuredClone(result.definition))
        setMessage({
          text: result.deletedAnswers
            ? 'Saved. The old answers were deleted and the mail is being analyzed again.'
            : 'Saved. All answers were kept.',
          failed: false
        })
      } else if (result.reason === 'needs_confirmation') {
        setConfirming(true)
      } else {
        setMessage({
          text:
            result.reason === 'invalid'
              ? (result.errors[0]?.message ?? 'The questions are not valid.')
              : result.message,
          failed: true
        })
      }
    } finally {
      setSaving(false)
    }
  }

  async function exportDraft(): Promise<void> {
    const next = tidy()
    if (!next) return
    const result = await window.inhouse.exportDefinition(next)
    if (result.ok) setMessage({ text: `Exported to ${result.path}`, failed: false })
    else if (result.message) setMessage({ text: result.message, failed: true })
  }

  async function importDraft(): Promise<void> {
    const result = await window.inhouse.importDefinition()
    if (result.ok) {
      setDraft(result.definition)
      setSelected(result.definition.fields[0]?.id ?? null)
      setMessage({ text: 'Imported into the editor. Nothing changes until you save.', failed: false })
    } else if (result.message) {
      const detail = result.errors[0]?.message
      setMessage({ text: detail ? `${result.message} ${detail}` : result.message, failed: true })
    }
  }

  function useBuiltIn(): void {
    setDraft(structuredClone(DEFAULT_DEFINITION))
    setSelected(DEFAULT_DEFINITION.fields[0]?.id ?? null)
    setMessage({ text: 'The built-in questions are in the editor. Nothing changes until you save.', failed: false })
  }

  const current = () => SECTIONS.find((candidate) => candidate.id === section())!
  const editing = (): boolean => EDITING.includes(section())
  /** Problems that do not belong to one question, shown next to Save. */
  const generalError = (): string | undefined =>
    errors().find((error) => !error.where.startsWith('field:'))?.message ??
    (errors().length > 0 ? 'A question needs fixing before this can be saved.' : undefined)

  return (
    <main class="settings">
      <nav class="panel settings__nav" aria-label="Settings">
        <For each={SECTIONS}>
          {(item) => (
            <button
              class="settings__link"
              aria-current={section() === item.id ? 'page' : undefined}
              onClick={() => setSection(item.id)}
            >
              {item.icon(17)}
              <span class="settings__name">{item.name}</span>
              <Show when={EDITING.includes(item.id) && dirty() && item.id === 'questions'}>
                <span class="settings__dot" title="Unsaved changes" />
              </Show>
            </button>
          )}
        </For>
      </nav>

      <div class="panel settings__main">
        <div class="settings__scroll">
          <header class="page-head">
            <span class="page-head__icon">{current().icon(20)}</span>
            <div class="page-head__text">
              <h1>{current().name}</h1>
              <p class="lead">{current().about}</p>
            </div>
            <Show when={section() === 'questions'}>
              <div class="settings__tools">
                <button class="button button--ghost" onClick={() => void importDraft()}>
                  <DownloadIcon size={16} />
                  Import
                </button>
                <button
                  class="button button--ghost"
                  disabled={tidy() === null}
                  onClick={() => void exportDraft()}
                >
                  <UploadIcon size={16} />
                  Export
                </button>
                <button class="button button--ghost" onClick={useBuiltIn}>
                  <RefreshIcon size={16} />
                  Built-in questions
                </button>
              </div>
            </Show>
          </header>

          <Switch>
            <Match when={section() === 'questions'}>
              <Questions
                draft={draft()}
                errors={errors()}
                selected={selected()}
                onSelect={setSelected}
                onChange={change}
              />
            </Match>
            <Match when={section() === 'prompt'}>
              <PromptSection draft={draft()} errors={errors()} cost={costLine()} onChange={change} />
            </Match>
            <Match when={section() === 'try'}>
              <TrySection draft={tidy()} saved={saved()} changed={dirty()} />
            </Match>
            <Match when={section() === 'conversation'}>
              <Conversation />
            </Match>
            <Match when={section() === 'model'}>
              <Models analyzed={props.analysis.analyzed} onChanged={props.onChanged} />
            </Match>
            <Match when={section() === 'mailboxes'}>
              <Mailboxes accounts={props.accounts} syncs={props.syncs} onChanged={props.onChanged} />
            </Match>
            <Match when={section() === 'appearance'}>
              <Appearance />
            </Match>
          </Switch>
        </div>

        <Show when={editing() && (dirty() || message())}>
          <footer class="savebar" data-deletes={dirty() && deletes() ? 'true' : 'false'}>
            <p class="savebar__text" role="status">
              <Show
                when={dirty()}
                fallback={
                  <span class={message()?.failed ? 'savebar__failed' : undefined}>{message()?.text}</span>
                }
              >
                <Show
                  when={tidy()}
                  fallback={<span class="savebar__failed">{generalError()}</span>}
                >
                  <Show
                    when={deletes()}
                    fallback={<strong>Saving keeps all answers.</strong>}
                  >
                    <strong>
                      {props.analysis.analyzed > 0
                        ? `Saving deletes all answers (${formatCount(props.analysis.analyzed)} messages).`
                        : 'Saving changes what the model is asked.'}
                    </strong>{' '}
                    <Show when={secondsEach() !== null && props.analysis.total > 0}>
                      Analyzing the mail again takes{' '}
                      {formatDuration((secondsEach() ?? 0) * props.analysis.total)}.
                    </Show>
                  </Show>
                </Show>
                <Show when={message()}>
                  {(shown) => (
                    <span class={shown().failed ? 'savebar__failed' : 'savebar__note'}> {shown().text}</span>
                  )}
                </Show>
              </Show>
            </p>
            <Show when={dirty()}>
              <button class="button" disabled={saving()} onClick={discard}>
                Discard changes
              </button>
              <button
                class="button button--primary"
                disabled={tidy() === null || saving()}
                onClick={() => void save(false)}
              >
                Save
              </button>
            </Show>
          </footer>
        </Show>
      </div>

      <Show when={confirming()}>
        <ConfirmDialog
          title="Delete all answers and start over?"
          confirm="Delete answers and save"
          onCancel={() => setConfirming(false)}
          onConfirm={() => void save(true)}
        >
          <p>
            This change alters what the model is asked, so the answers it has given are no longer
            answers to these questions. The answers for all{' '}
            <strong>{formatCount(props.analysis.analyzed)}</strong> analyzed messages will be
            deleted, and the mail will be analyzed again from the start.
          </p>
          <Show when={secondsEach() !== null && props.analysis.total > 0}>
            <p>
              That takes {formatDuration((secondsEach() ?? 0) * props.analysis.total)} for the{' '}
              {formatCount(props.analysis.total)} messages downloaded. It runs in the background,
              newest mail first. The mail itself is not touched.
            </p>
          </Show>
          <p>This cannot be undone.</p>
        </ConfirmDialog>
      </Show>
    </main>
  )
}
