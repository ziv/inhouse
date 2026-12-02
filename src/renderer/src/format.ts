import type { MailAction, MailCategory, MailImportance } from '../../shared/analysis'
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

/** The same periods, phrased to describe mail that was downloaded. */
export const RANGE_SUMMARIES: Record<SyncRange, string> = {
  day: 'From the last day',
  week: 'From the last week',
  month: 'From the last month',
  year: 'From the last year',
  decade: 'From the last 10 years',
  all: 'All mail'
}

export const CATEGORY_LABELS: Record<MailCategory, string> = {
  personal: 'Personal',
  work: 'Work',
  transaction: 'Receipt',
  bill: 'Bill',
  account: 'Account',
  newsletter: 'Newsletter',
  promotion: 'Promotion',
  social: 'Social',
  other: 'Other'
}

/** What a message asks of its reader. Nothing is shown when it asks for nothing. */
export const ACTION_LABELS: Record<MailAction, string | null> = {
  reply: 'Reply',
  do: 'To do',
  read: 'Read',
  none: null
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

export const IMPORTANCE_LABELS: Record<MailImportance, string> = {
  high: 'Important',
  normal: 'Normal',
  low: 'Low'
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
