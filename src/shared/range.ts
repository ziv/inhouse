import type { SyncRange } from './types'

/**
 * The oldest moment a range covers, in epoch seconds (the unit Gmail's
 * `after:` search operator takes). Null means no lower limit.
 */
export function rangeStart(range: SyncRange, now: Date): number | null {
  const start = new Date(now)
  switch (range) {
    case 'day':
      start.setDate(start.getDate() - 1)
      break
    case 'week':
      start.setDate(start.getDate() - 7)
      break
    case 'month':
      start.setMonth(start.getMonth() - 1)
      break
    case 'year':
      start.setFullYear(start.getFullYear() - 1)
      break
    case 'decade':
      start.setFullYear(start.getFullYear() - 10)
      break
    case 'all':
      return null
  }
  return Math.floor(start.getTime() / 1000)
}

/**
 * Where a wider range starts, given where the mailbox's download starts now.
 * A download only ever reaches further back: asking for a shorter period than
 * the one already downloaded keeps the longer one.
 */
export function widened(
  current: { range: SyncRange; afterEpoch: number | null } | null,
  range: SyncRange,
  afterEpoch: number | null
): { range: SyncRange; afterEpoch: number | null } {
  if (!current) return { range, afterEpoch }
  if (current.afterEpoch === null) return current
  if (afterEpoch === null || afterEpoch < current.afterEpoch) return { range, afterEpoch }
  return current
}

/**
 * The periods that reach further back than a download that starts at `since`
 * (epoch ms; null means it already has all mail).
 */
export function widerRanges(
  ranges: readonly SyncRange[],
  since: number | null,
  now: Date
): SyncRange[] {
  if (since === null) return []
  return ranges.filter((range) => {
    const start = rangeStart(range, now)
    return start === null || start * 1000 < since
  })
}
