import { createSignal } from 'solid-js'

// How the window looks: light or dark, and which colour it is tinted with.
// Kept in this window's own storage; nothing else in the app depends on it.

export const MODES = ['system', 'light', 'dark'] as const
export type Mode = (typeof MODES)[number]

/** The tints on offer. The hues themselves are in styles.css, by these ids. */
export const COLORS = [
  { id: 'indigo', name: 'Indigo' },
  { id: 'blue', name: 'Blue' },
  { id: 'teal', name: 'Teal' },
  { id: 'green', name: 'Green' },
  { id: 'orange', name: 'Orange' },
  { id: 'rose', name: 'Rose' },
  { id: 'graphite', name: 'Graphite' }
] as const
export type ColorId = (typeof COLORS)[number]['id']

export interface Appearance {
  mode: Mode
  color: ColorId
}

const STORAGE_KEY = 'inhouse.appearance'
const DEFAULT: Appearance = { mode: 'system', color: 'indigo' }

function stored(): Appearance {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (typeof raw !== 'object' || raw === null) return DEFAULT
    const { mode, color } = raw as Record<string, unknown>
    return {
      mode: MODES.find((candidate) => candidate === mode) ?? DEFAULT.mode,
      color: COLORS.find((candidate) => candidate.id === color)?.id ?? DEFAULT.color
    }
  } catch {
    return DEFAULT
  }
}

const system = window.matchMedia('(prefers-color-scheme: dark)')

/**
 * The look in force. A signal only shows a new value once the change has been
 * drawn, so two changes in a row are worked out from this instead.
 */
let latest = stored()

const [appearance, setAppearance] = createSignal<Appearance>(latest)
const [systemDark, setSystemDark] = createSignal(system.matches)

export { appearance }

/** Whether the window is dark right now, whichever way that was decided. */
export const isDark = (): boolean =>
  appearance().mode === 'dark' || (appearance().mode === 'system' && systemDark())

/** Puts a look on the page. The stylesheet does the rest from these two attributes. */
function show(look: Appearance, dark: boolean): void {
  const root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.color = look.color
}

const darkFor = (look: Appearance): boolean =>
  look.mode === 'dark' || (look.mode === 'system' && system.matches)

function change(next: Appearance): void {
  latest = next
  setAppearance(next)
  show(next, darkFor(next))
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Without storage the choice lasts until the window closes.
  }
}

export const setMode = (mode: Mode): void => change({ ...latest, mode })
export const setColor = (color: ColorId): void => change({ ...latest, color })

/** The one-click switch: to whichever of light and dark is not showing. */
export const toggleDark = (): void => setMode(darkFor(latest) ? 'light' : 'dark')

/** Called once, before anything is drawn, so the window never opens in the wrong colours. */
export function startTheme(): void {
  show(latest, darkFor(latest))
  system.addEventListener('change', (event) => {
    setSystemDark(event.matches)
    if (latest.mode === 'system') show(latest, event.matches)
  })
}
