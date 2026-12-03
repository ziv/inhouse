import { For } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { MonitorIcon, MoonIcon, SunIcon } from '../icons'
import { appearance, COLORS, setColor, setMode, type Mode } from '../theme'

const MODE_CHOICES: readonly { id: Mode; name: string; icon: () => JSX.Element }[] = [
  { id: 'system', name: 'Same as this computer', icon: () => <MonitorIcon size={16} /> },
  { id: 'light', name: 'Light', icon: () => <SunIcon size={16} /> },
  { id: 'dark', name: 'Dark', icon: () => <MoonIcon size={16} /> }
]

/** How the window looks. Takes effect at once and is remembered on this computer. */
export function Appearance() {
  return (
    <div class="editor">
      <fieldset class="editor__group">
        <legend>Light or dark</legend>
        <div class="segmented" role="group" aria-label="Light or dark">
          <For each={MODE_CHOICES}>
            {(choice) => (
              <button
                aria-pressed={appearance().mode === choice.id ? 'true' : 'false'}
                onClick={() => setMode(choice.id)}
              >
                {choice.icon()}
                {choice.name}
              </button>
            )}
          </For>
        </div>
        <p class="hint">
          The button at the top right of the window switches between light and dark as well.
        </p>
      </fieldset>

      <fieldset class="editor__group">
        <legend>Colour</legend>
        <div class="swatches" role="group" aria-label="Colour">
          <For each={COLORS}>
            {(color) => (
              <button
                class="swatch"
                data-color={color.id}
                aria-pressed={appearance().color === color.id ? 'true' : 'false'}
                onClick={() => setColor(color.id)}
              >
                <span class="swatch__sample" aria-hidden="true" />
                {color.name}
              </button>
            )}
          </For>
        </div>
        <p class="hint">
          The colour tints the window and its buttons. The colours of the answers are set with each
          question.
        </p>
      </fieldset>
    </div>
  )
}
