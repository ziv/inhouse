import type { MailLabel } from '../../shared/mail'
import type { SyncRange } from '../../shared/types'

/** File and disk sizes, in decimal units like the operating system shows them. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`
}

/** Installed memory, which is sold and labelled in binary gigabytes. */
export function formatMemory(bytes: number): string {
  return `${Math.round(bytes / 2 ** 30)} GB`
}

export function formatTimeLeft(seconds: number): string {
  if (seconds < 60) return 'less than a minute left'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `about ${minutes} min left`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `about ${hours} h left` : `about ${hours} h ${rest} min left`
}

/** How long something takes, roughly: "about 40 min", "about 3 h 20 min". */
export function formatDuration(seconds: number): string {
  if (seconds < 90) return 'about a minute'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `about ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours >= 48) return `about ${Math.round(hours / 24)} days`
  const rest = minutes % 60
  return rest === 0 ? `about ${hours} h` : `about ${hours} h ${rest} min`
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}

/** The history periods as offered when choosing one. */
export const RANGE_LABELS: Record<SyncRange, string> = {
  day: 'The last day',
  week: 'The last week',
  month: 'The last month',
  year: 'The last year',
  decade: 'The last 10 years',
  all: 'Everything'
}

/** How far back the downloaded mail of a mailbox goes, from the moment it starts at. */
export function formatSince(since: number | null): string {
  return since === null ? 'All mail' : `Since ${formatDate(since)}`
}

/** A day with its year, such as "Nov 3, 2026". */
export function formatDate(epochMs: number): string {
  return new Date(epochMs).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}

/** A mailbox's downloaded mail in a few words: how far back it goes and when it was last checked. */
export function describeMail(status: { since: number | null; checkedAt: number | null }): string {
  const since = formatSince(status.since)
  return status.checkedAt === null ? since : `${since} · checked ${formatListDate(status.checkedAt)}`
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)
  } catch {
    // Not a currency code the system knows.
    return `${amount} ${currency}`
  }
}

/** A calendar date stored as YYYY-MM-DD. */
export function formatDay(day: string): string {
  const date = new Date(`${day}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? day
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** Gmail's own marks, as offered for filtering. */
export const LABEL_LABELS: Record<MailLabel, string> = {
  inbox: 'Inbox',
  sent: 'Sent',
  unread: 'Unread',
  starred: 'Starred',
  important: 'Marked important by Gmail',
  primary: 'Primary tab',
  promotions: 'Promotions tab',
  social: 'Social tab',
  updates: 'Updates tab',
  forums: 'Forums tab'
}

/** The name part of a From header, or the address when there is no name. */
export function senderName(from: string | null): string {
  if (!from) return 'Unknown sender'
  const name = from
    .replace(/<[^>]*>/, '')
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\\"/g, '"')
  return name || from.replace(/[<>]/g, '').trim()
}

/** The colours a sender's circle can have. Names of the chip colours in the stylesheet. */
const AVATAR_TONES = ['blue', 'green', 'amber', 'red', 'purple'] as const
export type AvatarTone = (typeof AVATAR_TONES)[number] | 'accent'

/**
 * The circle shown next to a message: the first letter of who sent it, in a
 * colour that is always the same for the same sender. Null is the person's own
 * mail, which takes the colour of the window.
 */
export function avatarOf(from: string | null): { letter: string; tone: AvatarTone } {
  if (from === null) return { letter: 'Y', tone: 'accent' }
  const name = senderName(from)
  const first = [...name].find((char) => /[\p{L}\p{N}]/u.test(char)) ?? '?'
  let hash = 0
  for (const char of from.toLowerCase()) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 9973
  return { letter: first.toUpperCase(), tone: AVATAR_TONES[hash % AVATAR_TONES.length] ?? 'blue' }
}

/** A short date for a list: the time today, the day this year, otherwise the full date. */
export function formatListDate(epochMs: number | null, now = new Date()): string {
  if (epochMs === null) return ''
  const date = new Date(epochMs)
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  }
  const sameYear = date.getFullYear() === now.getFullYear()
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' })
  })
}

export function formatFullDate(epochMs: number | null): string {
  if (epochMs === null) return ''
  return new Date(epochMs).toLocaleString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}
