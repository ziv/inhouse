// Which stored answers still count. Pure, so the rule can be tested on its own.

/**
 * What every stored answer was given under: the questions (a definition's
 * fingerprint, which also covers the wording the app adds) and the model that
 * answered. Answers are kept only while this stays the same; when either part
 * changes they are all deleted, never some of them.
 */
export function answersKey(fingerprint: string, modelId: string | null): string {
  return `${fingerprint}:${modelId ?? ''}`
}

/** The model named in a key, or null when it names none. */
export function modelOfKey(key: string | null): string | null {
  const at = key?.indexOf(':') ?? -1
  return key !== null && at >= 0 ? key.slice(at + 1) || null : null
}

export interface Belonging {
  /** The key answers must carry from now on. */
  key: string
  /**
   * keep: the stored answers are these questions' and this model's.
   * adopt: they are, but that was not written down yet; write it down.
   * delete: they are not; every one of them goes.
   */
  action: 'keep' | 'adopt' | 'delete'
}

/**
 * Compares what the stored answers were given under (`stored`, null when
 * nothing was ever recorded) with the questions in use and the installed
 * model.
 *
 * With no model installed nothing can be asked, so the model the answers
 * came from stays the one on record: losing the model file does not cost the
 * answers unless a different model is installed afterwards.
 */
export function settle(
  stored: string | null,
  fingerprint: string,
  installedModel: string | null
): Belonging {
  const key = answersKey(fingerprint, installedModel ?? modelOfKey(stored))
  if (stored === key) return { key, action: 'keep' }
  // Nothing recorded yet: answers from before questions could be edited, which
  // were given to the built-in questions. Or no model had been named so far.
  if (stored === null || stored === answersKey(fingerprint, null)) return { key, action: 'adopt' }
  return { key, action: 'delete' }
}
