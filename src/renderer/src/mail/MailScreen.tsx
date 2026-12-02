import { createSignal, For, onCleanup, Show } from 'solid-js'
import type {
  MailCursor,
  MailDetail,
  MailFilter,
  MailListItem
} from '../../../shared/mail'
import { ACTION_LABELS, CATEGORY_LABELS, formatListDate, senderName } from '../format'
import { Chat } from './Chat'
import { Filters, isEmptyFilter } from './Filters'
import { Reader } from './Reader'

/** Typing in a filter waits this long for the next key before searching. */
const FILTER_DELAY_MS = 200
/** The next page is fetched when the list is scrolled this close to its end. */
const LOAD_MORE_WITHIN_PX = 400

/**
 * The downloaded mail: filters on top, the matching messages on the left, the
 * open message on the right, and questions to the model at the bottom.
 * Read-only throughout.
 */
export function MailScreen() {
  const [filter, setFilter] = createSignal<MailFilter>({})
  const [items, setItems] = createSignal<MailListItem[]>([])
  const [next, setNext] = createSignal<MailCursor | null>(null)
  const [matching, setMatching] = createSignal<number | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [open, setOpen] = createSignal<MailDetail | null>(null)

  /** Counts filter changes, so a slow answer to an old filter is not shown over a newer one. */
  let generation = 0
  let loadingMore = false
  let timer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => clearTimeout(timer))

  async function load(): Promise<void> {
    const mine = ++generation
    const current = filter()
    const [page, count] = await Promise.all([
      window.inhouse.listMail(current, null),
      window.inhouse.countMail(current)
    ])
    if (mine !== generation) return
    setItems(page.items)
    setNext(page.next)
    setMatching(count)
    setLoading(false)
  }

  async function loadMore(): Promise<void> {
    const cursor = next()
    if (!cursor || loadingMore) return
    loadingMore = true
    const mine = generation
    try {
      const page = await window.inhouse.listMail(filter(), cursor)
      if (mine !== generation) return
      setItems([...items(), ...page.items])
      setNext(page.next)
    } finally {
      loadingMore = false
    }
  }

  function changeFilter(changed: MailFilter): void {
    setFilter(changed)
    clearTimeout(timer)
    timer = setTimeout(() => void load(), FILTER_DELAY_MS)
  }

  async function read(item: MailListItem): Promise<void> {
    const message = await window.inhouse.getMail(item.accountId, item.id)
    if (message) setOpen(message)
  }

  const isOpen = (item: MailListItem): boolean =>
    open()?.id === item.id && open()?.accountId === item.accountId

  /** Arrow keys move through the list the way they do in any mail program. */
  function onListKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const list = items()
    const at = list.findIndex(isOpen)
    const to = event.key === 'ArrowDown' ? at + 1 : at - 1
    const target = list[Math.max(0, Math.min(list.length - 1, to))]
    if (!target) return
    void read(target)
    const row = (event.currentTarget as HTMLElement).querySelector(`[data-id="${CSS.escape(target.id)}"]`)
    row?.scrollIntoView({ block: 'nearest' })
  }

  function onListScroll(event: Event): void {
    const list = event.currentTarget as HTMLElement
    if (list.scrollHeight - list.scrollTop - list.clientHeight < LOAD_MORE_WITHIN_PX) void loadMore()
  }

  // After setup has finished, so the first load does not write state while this is being set up.
  queueMicrotask(() => void load())

  return (
    <main class="mail">
      <Filters
        filter={filter()}
        matching={matching()}
        onChange={changeFilter}
        onRefresh={() => void load()}
      />

      <div class="mail__panes">
        <div class="mail__list" tabindex="0" onKeyDown={onListKey} onScroll={onListScroll}>
          <Show when={!loading() && items().length === 0}>
            <p class="mail__empty">
              {isEmptyFilter(filter())
                ? 'No mail has been downloaded yet. The Status tab shows how the download is going.'
                : 'No messages match these filters.'}
            </p>
          </Show>
          <For each={items()}>
            {(item) => (
              <button
                class="mail-row"
                data-id={item.id}
                data-open={isOpen(item) ? 'true' : 'false'}
                data-unread={item.unread ? 'true' : 'false'}
                onClick={() => void read(item)}
              >
                <span class="mail-row__top">
                  <span class="mail-row__from" dir="auto">
                    {item.sent ? 'You' : senderName(item.from)}
                  </span>
                  <span class="mail-row__date">
                    {item.hasAttachment ? '📎 ' : ''}
                    {formatListDate(item.receivedAt)}
                  </span>
                </span>
                <span class="mail-row__subject" dir="auto">
                  {item.subject ?? '(no subject)'}
                </span>
                <span class="mail-row__preview" dir="auto">
                  {item.analysis?.summary ?? item.snippet}
                </span>
                <Show when={item.analysis}>
                  {(analysis) => (
                    <span class="mail-row__tags">
                      <span class="chip">{CATEGORY_LABELS[analysis().category]}</span>
                      <Show when={ACTION_LABELS[analysis().action]}>
                        <span class="chip chip--action">{ACTION_LABELS[analysis().action]}</span>
                      </Show>
                      <Show when={analysis().importance === 'high'}>
                        <span class="chip chip--important">Important</span>
                      </Show>
                    </span>
                  )}
                </Show>
              </button>
            )}
          </For>
        </div>

        <div class="mail__reader">
          <Show
            when={open()}
            fallback={<p class="mail__empty">Choose a message to read it.</p>}
          >
            {(message) => <Reader message={message()} onClose={() => setOpen(null)} />}
          </Show>
        </div>
      </div>

      <Chat
        filter={filter()}
        matching={matching()}
        open={open() ? { accountId: open()!.accountId, id: open()!.id } : null}
      />
    </main>
  )
}
