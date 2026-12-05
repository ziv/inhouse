import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { net } from 'electron'

// This file deliberately imports nothing from Electron or the rest of the app,
// so the download logic can be exercised with plain Node.

export type DownloadFailure = 'cancelled' | 'network' | 'disk_full' | 'checksum'

export class DownloadError extends Error {
  readonly code: DownloadFailure

  constructor(code: DownloadFailure, message: string) {
    super(message)
    this.name = 'DownloadError'
    this.code = code
  }
}

export interface DownloadRequest {
  url: string
  /** Final path. Only ever holds a complete, verified file. */
  destination: string
  sizeBytes: number
  /** Expected SHA-256 of the whole file, lowercase hex. */
  sha256: string
  signal: AbortSignal
  onProgress: (phase: 'downloading' | 'verifying', doneBytes: number, totalBytes: number) => void
}

const PROGRESS_INTERVAL_MS = 200

export function partialPath(destination: string): string {
  return `${destination}.part`
}

/**
 * Downloads to `<destination>.part`, continuing from whatever is already
 * there, then checks size and SHA-256 before moving the file into place.
 *
 * A cancelled or interrupted download keeps its partial file so the next
 * attempt resumes. A file that fails verification is deleted.
 */
export async function downloadFile(request: DownloadRequest): Promise<void> {
  const part = partialPath(request.destination)
  try {
    let have = await sizeOf(part)
    if (have > request.sizeBytes) {
      await rm(part, { force: true })
      have = 0
    }
    if (have < request.sizeBytes) {
      await fetchInto(part, have, request)
    }

    const finalSize = await sizeOf(part)
    if (finalSize !== request.sizeBytes) {
      if (finalSize > request.sizeBytes) await rm(part, { force: true })
      throw new DownloadError(
        'network',
        'The download ended early. Try again to continue where it stopped.'
      )
    }

    const digest = await hashFile(part, request)
    if (digest !== request.sha256) {
      await rm(part, { force: true })
      throw new DownloadError(
        'checksum',
        'The downloaded file does not match the expected checksum, so it was deleted.'
      )
    }

    await rename(part, request.destination)
  } catch (err) {
    throw toDownloadError(err, request.signal)
  }
}

async function fetchInto(part: string, have: number, request: DownloadRequest): Promise<void> {
  const headers: Record<string, string> = { 'Accept-Encoding': 'identity' }
  if (have > 0) headers.Range = `bytes=${have}-`

  let response = await net.fetch(request.url, { headers, signal: request.signal })

  // The partial file no longer lines up with what the server has: start over.
  if (have > 0 && response.status === 416) {
    await response.body?.cancel()
    await rm(part, { force: true })
    have = 0
    response = await net.fetch(request.url, {
      headers: { 'Accept-Encoding': 'identity' },
      signal: request.signal
    })
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw new DownloadError('network', `The download server answered with HTTP ${response.status}.`)
  }
  // A plain 200 to a range request means the server is sending the whole file.
  const resuming = have > 0 && response.status === 206
  let received = resuming ? have : 0

  let lastReport = 0
  const report = (force: boolean): void => {
    const now = Date.now()
    if (!force && now - lastReport < PROGRESS_INTERVAL_MS) return
    lastReport = now
    request.onProgress('downloading', Math.min(received, request.sizeBytes), request.sizeBytes)
  }
  report(true)

  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      report(false)
      callback(null, chunk)
    }
  })

  await pipeline(
    Readable.fromWeb(response.body as import('node:stream/web').ReadableStream<Uint8Array>),
    counter,
    createWriteStream(part, { flags: resuming ? 'a' : 'w' }),
    { signal: request.signal }
  )
  report(true)
}

async function hashFile(path: string, request: DownloadRequest): Promise<string> {
  const hash = createHash('sha256')
  let hashed = 0
  let lastReport = 0
  request.onProgress('verifying', 0, request.sizeBytes)

  const stream = createReadStream(path, { highWaterMark: 4 * 1024 * 1024, signal: request.signal })
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    hash.update(chunk)
    hashed += chunk.length
    const now = Date.now()
    if (now - lastReport >= PROGRESS_INTERVAL_MS) {
      lastReport = now
      request.onProgress('verifying', hashed, request.sizeBytes)
    }
  }
  request.onProgress('verifying', request.sizeBytes, request.sizeBytes)
  return hash.digest('hex')
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size
  } catch {
    return 0
  }
}

function toDownloadError(err: unknown, signal: AbortSignal): DownloadError {
  if (err instanceof DownloadError) return err
  if (signal.aborted) {
    return new DownloadError('cancelled', 'The download was paused.')
  }
  const code = (err as NodeJS.ErrnoException | undefined)?.code
  if (code === 'ENOSPC') {
    return new DownloadError('disk_full', 'The disk filled up during the download.')
  }
  const detail = err instanceof Error ? err.message : String(err)
  return new DownloadError(
    'network',
    `The download was interrupted (${detail}). Try again to continue where it stopped.`
  )
}
