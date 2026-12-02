/** A message as Gmail returns it with `format=full`. Only the fields used here. */
export interface GmailMessage {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  historyId?: string
  /** Epoch milliseconds, as a string. */
  internalDate?: string
  sizeEstimate?: number
  payload?: GmailPart
}

export interface GmailPart {
  mimeType?: string
  filename?: string
  headers?: { name: string; value: string }[]
  body?: { size?: number; data?: string; attachmentId?: string }
  parts?: GmailPart[]
}

export interface AttachmentInfo {
  filename: string
  mimeType: string
  size: number
  attachmentId: string | null
}

export interface ParsedMessage {
  id: string
  threadId: string
  internalDate: number | null
  historyId: string | null
  labelIds: string[]
  sizeEstimate: number | null
  snippet: string
  subject: string | null
  from: string | null
  to: string | null
  cc: string | null
  date: string | null
  messageIdHeader: string | null
  headers: { name: string; value: string }[]
  bodyText: string | null
  bodyHtml: string | null
  attachments: AttachmentInfo[]
}

/** A text body Gmail did not inline because of its size; it has to be fetched separately. */
export interface DeferredBody {
  kind: 'text' | 'html'
  attachmentId: string
  charset: string | null
}

/**
 * Pulls the parts worth keeping out of Gmail's MIME tree: headers, the plain
 * and HTML bodies, and a description of each attachment (not its content).
 */
export function parseGmailMessage(message: GmailMessage): {
  parsed: ParsedMessage
  deferred: DeferredBody[]
} {
  const headers = message.payload?.headers ?? []
  const header = (name: string): string | null =>
    headers.find((h) => h.name.toLowerCase() === name)?.value ?? null

  const text: string[] = []
  const html: string[] = []
  const attachments: AttachmentInfo[] = []
  const deferred: DeferredBody[] = []

  const walk = (part: GmailPart): void => {
    const mimeType = (part.mimeType ?? '').toLowerCase()
    if (mimeType.startsWith('multipart/')) {
      part.parts?.forEach(walk)
      return
    }

    const kind = mimeType === 'text/plain' ? 'text' : mimeType === 'text/html' ? 'html' : null
    if (kind && !part.filename) {
      const charset = charsetOf(part)
      if (part.body?.data) {
        ;(kind === 'text' ? text : html).push(decodeBody(part.body.data, charset))
      } else if (part.body?.attachmentId) {
        deferred.push({ kind, attachmentId: part.body.attachmentId, charset })
      }
      return
    }

    if (part.filename || part.body?.attachmentId) {
      attachments.push({
        filename: part.filename ?? '',
        mimeType: part.mimeType ?? 'application/octet-stream',
        size: part.body?.size ?? 0,
        attachmentId: part.body?.attachmentId ?? null
      })
    }
    // A forwarded message arrives as a nested message with parts of its own.
    part.parts?.forEach(walk)
  }
  if (message.payload) walk(message.payload)

  const internalDate = Number(message.internalDate)
  return {
    deferred,
    parsed: {
      id: message.id,
      threadId: message.threadId,
      internalDate: Number.isFinite(internalDate) && message.internalDate ? internalDate : null,
      historyId: message.historyId ?? null,
      labelIds: message.labelIds ?? [],
      sizeEstimate: message.sizeEstimate ?? null,
      snippet: message.snippet ?? '',
      subject: header('subject'),
      from: header('from'),
      to: header('to'),
      cc: header('cc'),
      date: header('date'),
      messageIdHeader: header('message-id'),
      headers,
      bodyText: text.length > 0 ? text.join('\n') : null,
      bodyHtml: html.length > 0 ? html.join('\n') : null,
      attachments
    }
  }
}

function charsetOf(part: GmailPart): string | null {
  const contentType = part.headers?.find((h) => h.name.toLowerCase() === 'content-type')?.value
  const match = /charset\s*=\s*"?([^";\s]+)"?/i.exec(contentType ?? '')
  return match?.[1] ?? null
}

/**
 * Body data is base64url. The bytes are usually UTF-8, so that is tried
 * strictly first; only if they are not valid UTF-8 is the charset the message
 * declares used (older mail in Hebrew, for one, is often windows-1255).
 */
export function decodeBody(data: string, charset: string | null): string {
  const bytes = Buffer.from(data, 'base64url')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // Not UTF-8.
  }
  if (charset) {
    try {
      return new TextDecoder(charset).decode(bytes)
    } catch {
      // Unknown charset label.
    }
  }
  return new TextDecoder('utf-8').decode(bytes)
}
