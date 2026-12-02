import type { ConnectErrorCode, ConnectResult } from '../shared/types'

export class ConnectError extends Error {
  readonly code: ConnectErrorCode

  constructor(code: ConnectErrorCode, message: string) {
    super(message)
    this.name = 'ConnectError'
    this.code = code
  }
}

export function toConnectFailure(err: unknown): Extract<ConnectResult, { ok: false }> {
  if (err instanceof ConnectError) {
    return { ok: false, code: err.code, message: err.message }
  }
  console.error('Unexpected error while connecting an account:', err)
  return {
    ok: false,
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Something went wrong.'
  }
}
