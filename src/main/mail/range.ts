import type { SyncRange } from '../../shared/types'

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
