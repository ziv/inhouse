import { createSignal, For, onCleanup, Show } from 'solid-js'
import type {
  MailCursor,
  MailDetail,
  MailFilter,
  MailListItem
} from '../../../shared/mail'
import type { Definition } from '../../../shared/schema'
import type { SyncStatus } from '../../../shared/types'
import { AnswerMarks, fieldsById, summaryOf } from '../Answers'
import { avatarOf, formatCount, formatListDate, senderName } from '../format'
import { FilterIcon, InboxIcon, PaperclipIcon, RefreshIcon, SearchIcon } from '../icons'
import { Chat } from './Chat'
import { Filters, isEmptyFilter } from './Filters'
import { Reader } from './Reader'

/** Typing in a filter waits this long for the next key before searching. */
const FILTER_DELAY_MS = 200
/** The next page is fetched when the list is scrolled this close to its end. */
const LOAD_MORE_WITHIN_PX = 400
/** Neither the list nor the conversation can be dragged smaller than this. */
const MIN_PANE_PX = 170
const CHAT_HEIGHT_KEY = 'inhouse.chatHeight'
/** While mail is arriving, the list is read again at most this often. */
const ARRIVAL_RELOAD_MS = 4000
/** Arriving mail is only shown by itself while the list is this close to its top. */
const AT_TOP_PX = 40

function storedChatHeight(): number | null {
  const value = Number(localStorage.getItem(CHAT_HEIGHT_KEY))
  return Number.isFinite(value) && value >= MIN_PANE_PX ? value : null
}

/**
 * The downloaded mail: what to show on the left, the matching messages on the
 * right, and the conversation with the model under them. A message that is
 * opened takes the place of the list until it is closed. Read-only throughout.
 */
export function MailScreen(props: { definition: Definition; syncs: SyncStatus[] }) {
  const chips = () => fieldsById(props.definition, props.definition.display.listChips)

  const [filter, setFilter] = createSignal<MailFilter>({})
  const [items, setItems] = createSignal<MailListItem[]>([])
  const [next, setNext] = createSignal<MailCursor | null>(null)
  const [matching, setMatching] = createSignal<number | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [open, setOpen] = createSignal<MailDetail | null>(null)
  const [showFilters, setShowFilters] = createSignal(true)
  /** Height of the conversation once it has been dragged; until then the stylesheet decides. */
  const [chatHeight, setChatHeight] = createSignal<number | null>(storedChatHeight())

  let screen: HTMLElement | undefined
  let column: HTMLDivElement | undefined
  let list: HTMLDivElement | undefined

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

  /** A download is going on in some mailbox. */
  const downloading = (): boolean => props.syncs.some((sync) => sync.running)

  /** Asks every mailbox for mail that arrived since the last download. */
  function getNewMail(): void {
    void window.inhouse.checkNewMail()
    void load()
  }

  // Mail that arrives shows up by itself, unless the person is further down the
  // list, where putting the first page back would lose their place.
  let lastArrival = 0
  onCleanup(
    window.inhouse.onSyncProgress((status) => {
      if ((list?.scrollTop ?? 0) > AT_TOP_PX) return
      const now = Date.now()
      if (status.running && now - lastArrival < ARRIVAL_RELOAD_MS) return
      lastArrival = now
      void load()
    })
  )

  function changeFilter(changed: MailFilter): void {
    setFilter(changed)
    clearTimeout(timer)
    timer = setTimeout(() => void load(), FILTER_DELAY_MS)
  }

  async function read(item: MailListItem): Promise<void> {
    const message = await window.inhouse.getMail(item.accountId, item.id)
    if (message) setOpen(message)
  }

  const rowOf = (message: { id: string }): HTMLElement | null =>
    list?.querySelector<HTMLElement>(`[data-id="${CSS.escape(message.id)}"]`) ?? null

  /** Back to the list, at the message that was being read. */
  function close(): void {
    const was = open()
    setOpen(null)
    // The list can only take focus again once it is no longer covered.
    if (was) {
      setTimeout(() => {
        const row = rowOf(was)
        row?.scrollIntoView({ block: 'nearest' })
        row?.focus()
      })
    }
  }

  /** Where the open message is in the list, or -1. */
  const openAt = (): number => {
    const message = open()
    return message
      ? items().findIndex((item) => item.id === message.id && item.accountId === message.accountId)
      : -1
  }
  /** Opens the message before (-1) or after (1) the one being read. */
  const step = (by: -1 | 1): (() => void) | undefined => {
    const target = openAt() < 0 ? undefined : items()[openAt() + by]
    return target ? () => void read(target) : undefined
  }

  /** In the list, the arrow keys move from one message to the next; Return opens one. */
  function onListKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = [...(list?.querySelectorAll<HTMLElement>('.mail-row') ?? [])]
    if (rows.length === 0) return
    event.preventDefault()
    const at = rows.indexOf(document.activeElement as HTMLElement)
    const to = event.key === 'ArrowDown' ? at + 1 : at - 1
    rows[Math.max(0, Math.min(rows.length - 1, to))]?.focus()
  }

  function onListScroll(event: Event): void {
    const target = event.currentTarget as HTMLElement
    if (target.scrollHeight - target.scrollTop - target.clientHeight < LOAD_MORE_WITHIN_PX) {
      void loadMore()
    }
  }

  /** Escape closes the open message, from wherever in the screen the keyboard is. */
  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !open() || event.defaultPrevented) return
    // Not while this screen is hidden behind another, or a question is being asked on top of it.
    if (!screen || screen.offsetParent === null || document.querySelector('dialog[open]')) return
    event.preventDefault()
    close()
  }
  window.addEventListener('keydown', onKey)
  onCleanup(() => window.removeEventListener('keydown', onKey))

  /** Dragging the gap between the list and the conversation gives one of them more room. */
  function startResize(event: PointerEvent): void {
    if (!column) return
    event.preventDefault()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    const bounds = column.getBoundingClientRect()
    let height = chatHeight()
    const move = (moved: PointerEvent): void => {
      const wanted = bounds.bottom - moved.clientY
      height = Math.round(Math.max(MIN_PANE_PX, Math.min(bounds.height - MIN_PANE_PX, wanted)))
      setChatHeight(height)
    }
    const stop = (): void => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', stop)
      handle.removeEventListener('pointercancel', stop)
      if (height !== null) localStorage.setItem(CHAT_HEIGHT_KEY, String(height))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', stop)
    handle.addEventListener('pointercancel', stop)
  }

  /** Back to the height the stylesheet gives the conversation. */
  function resetResize(): void {
    setChatHeight(null)
    localStorage.removeItem(CHAT_HEIGHT_KEY)
  }

  /** How many separate things the list is narrowed by, shown on the button that hides them. */
  const conditions = (): number => {
    const { fields, text: _text, ...rest } = filter()
    return (
      Object.keys(fields ?? {}).length +
      Object.values(rest).filter((value) => value !== undefined && value !== false && value !== '').length
    )
  }

  const count = (): string => {
    const found = matching()
    if (found === null) return ''
    return `${formatCount(found)} ${found === 1 ? 'message' : 'messages'}`
  }

  // After setup has finished, so the first load does not write state while this is being set up.
  queueMicrotask(() => void load())

  return (
    <main class="mail" ref={screen}>
      <aside class="panel filters" hidden={!showFilters()}>
        <Filters definition={props.definition} filter={filter()} onChange={changeFilter} />
      </aside>

      <div class="mail__column" ref={column}>
        <section class="panel mail__stage">
          <div class="mail__browse" inert={open() !== null}>
            <header class="toolbar">
              <button
                class="icon-button"
                aria-pressed={showFilters() ? 'true' : 'false'}
                aria-label={showFilters() ? 'Hide the filters' : 'Show the filters'}
                title={showFilters() ? 'Hide the filters' : 'Show the filters'}
                onClick={() => setShowFilters(!showFilters())}
              >
                <FilterIcon />
                <Show when={!showFilters() && conditions() > 0}>
                  <span class="icon-button__count">{conditions()}</span>
                </Show>
              </button>
              <label class="search">
                <SearchIcon size={16} />
                <input
                  type="search"
                  placeholder="Search subject, people and what the model wrote"
                  aria-label="Search"
                  value={filter().text ?? ''}
                  onInput={(event) => changeFilter({ ...filter(), text: event.currentTarget.value })}
                />
              </label>
              <span class="toolbar__count">{count()}</span>
              <button
                class="icon-button"
                data-busy={downloading() ? 'true' : 'false'}
                aria-label={downloading() ? 'Downloading mail' : 'Get new mail'}
                title={downloading() ? 'Downloading mail…' : 'Get new mail'}
                onClick={getNewMail}
              >
                <RefreshIcon />
              </button>
            </header>

            <div class="mail__list" ref={list} onKeyDown={onListKey} onScroll={onListScroll}>
              <Show when={!loading() && items().length === 0}>
                <div class="empty">
                  <span class="empty__icon">
                    <InboxIcon size={22} />
                  </span>
                  <p>
                    {isEmptyFilter(filter())
                      ? 'No mail has been downloaded yet. Status shows how the download is going.'
                      : 'No messages match these filters.'}
                  </p>
                  <Show when={!isEmptyFilter(filter())}>
                    <button class="button" onClick={() => changeFilter({})}>
                      Clear the filters
                    </button>
                  </Show>
                </div>
              </Show>
              <For each={items()}>
                {(item) => {
                  const avatar = avatarOf(item.sent ? null : item.from)
                  return (
                    <button
                      class="mail-row"
                      data-id={item.id}
                      data-unread={item.unread ? 'true' : 'false'}
                      onClick={() => void read(item)}
                    >
                      <span class={`avatar avatar--${avatar.tone}`} aria-hidden="true">
                        {avatar.letter}
                      </span>
                      <span class="mail-row__body">
                        <span class="mail-row__top">
                          <span class="mail-row__from" dir="auto">
                            {item.sent ? 'You' : senderName(item.from)}
                          </span>
                          <span class="mail-row__subject" dir="auto">
                            {item.subject ?? '(no subject)'}
                          </span>
                          <span class="mail-row__date">
                            <Show when={item.hasAttachment}>
                              <PaperclipIcon size={13} />
                            </Show>
                            {formatListDate(item.receivedAt)}
                          </span>
                        </span>
                        <span class="mail-row__bottom">
                          <span class="mail-row__preview" dir="auto">
                            {summaryOf(props.definition, item.answers) ?? item.snippet}
                          </span>
                          <Show when={item.answers}>
                            {(answers) => <AnswerMarks fields={chips()} answers={answers()} />}
                          </Show>
                        </span>
                      </span>
                    </button>
                  )
                }}
              </For>
            </div>
          </div>

          <Show when={open()}>
            {(message) => (
              <Reader
                message={message()}
                definition={props.definition}
                position={
                  openAt() < 0 || matching() === null
                    ? null
                    : `${formatCount(openAt() + 1)} of ${formatCount(matching() ?? 0)}`
                }
                onNewer={step(-1)}
                onOlder={step(1)}
                onClose={close}
              />
            )}
          </Show>
        </section>

        <div
          class="mail__resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Drag to resize the conversation"
          title="Drag to resize. Double-click to reset."
          onPointerDown={startResize}
          onDblClick={resetResize}
        />

        <Chat
          filter={filter()}
          matching={matching()}
          open={open() ? { accountId: open()!.accountId, id: open()!.id } : null}
          height={chatHeight()}
        />
      </div>
    </main>
  )
}
