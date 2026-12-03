import { MAIL_LABELS, type FieldFilter, type MailFilter } from '../../shared/mail'
import type { Definition } from '../../shared/schema'

// Nothing from the window is trusted to have the right shape. Pure, so it can
// be tested without Electron.

const MAX_TEXT_CHARS = 200
const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * A filter from anywhere, as one that is safe to turn into a query. Conditions
 * on answers are kept only for questions that are asked, and only the parts
 * that fit the kind of answer the question takes; a filter left over from
 * before the questions were changed loses the parts that no longer mean anything.
 */
export function toFilter(raw: unknown, definition: Definition): MailFilter {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX_TEXT_CHARS) : undefined
  const day = (value: unknown): string | undefined =>
    typeof value === 'string' && DAY.test(value) ? value : undefined

  const filter: MailFilter = {
    text: text(input.text),
    from: text(input.from),
    label: MAIL_LABELS.find((label) => label === input.label),
    after: day(input.after),
    before: day(input.before),
    hasAttachment: input.hasAttachment === true
  }

  const conditions =
    typeof input.fields === 'object' && input.fields !== null
      ? (input.fields as Record<string, unknown>)
      : {}
  const fields: Record<string, FieldFilter> = {}
  for (const field of definition.fields) {
    if (!field.enabled) continue
    const condition = conditions[field.id]
    if (typeof condition !== 'object' || condition === null) continue
    const kept = toFieldFilter(field, condition as Record<string, unknown>)
    if (Object.keys(kept).length > 0) fields[field.id] = kept
  }
  if (Object.keys(fields).length > 0) filter.fields = fields
  return filter
}

function toFieldFilter(
  field: Definition['fields'][number],
  input: Record<string, unknown>
): FieldFilter {
  const kept: FieldFilter = {}
  const number = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined
  const has = (): void => {
    if (typeof input.has === 'boolean') kept.has = input.has
  }

  switch (field.type) {
    case 'choice': {
      if (!Array.isArray(input.anyOf)) break
      const chosen = field.options
        .map((option) => option.id)
        .filter((id) => (input.anyOf as unknown[]).includes(id))
      if (chosen.length > 0) kept.anyOf = chosen
      break
    }
    case 'date':
      has()
      if (typeof input.from === 'string' && DAY.test(input.from)) kept.from = input.from
      if (typeof input.to === 'string' && DAY.test(input.to)) kept.to = input.to
      break
    case 'money':
    case 'number': {
      has()
      const min = number(input.min)
      const max = number(input.max)
      if (min !== undefined) kept.min = min
      if (max !== undefined) kept.max = max
      break
    }
    case 'yesno':
      if (typeof input.is === 'boolean') kept.is = input.is
      break
    case 'text':
      // Free text is found through the search box, not through a condition.
      break
  }
  return kept
}
