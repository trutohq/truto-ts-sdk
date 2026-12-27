export class TrutoError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public statusText: string,
    public response?: Response,
    public data?: unknown
  ) {
    super(message)
    this.name = 'TrutoError'
  }
}

/**
 * On an error of a write that may have gone through: a `TrutoError`, or the
 * error `fetch` threw when the connection broke.
 */
export type UnclearWriteError = Error & {
  truto_write_result: 'unclear'
  truto_write_message: string
}

const UNCLEAR_WRITE =
  'This write may have gone through, so the record may already exist. Check before you send it again.'

const UNCLEAR_KEYED_WRITE = `${UNCLEAR_WRITE} Then use a new Idempotency-Key: the old one can return this error again for 24 hours.`

/**
 * Says on `err` that its write may have gone through: at the end of its
 * message, and in two fields, which `JSON.stringify(err)` keeps.
 */
export function markUnclearWrite(err: unknown, keyed: boolean): void {
  if (!(err instanceof Error) || !Object.isExtensible(err)) return
  const text = keyed ? UNCLEAR_KEYED_WRITE : UNCLEAR_WRITE
  const old = err.message.trim()
  const separator = !old ? '' : /[.!?]$/.test(old) ? ' ' : '. '
  // The message of a DOMException is a getter, so it cannot be assigned.
  Object.defineProperty(err, 'message', {
    value: `${old}${separator}${text}`,
    writable: true,
    configurable: true,
  })
  Object.assign(err, {
    truto_write_result: 'unclear',
    truto_write_message: text,
  })
}

export class TrutoTimeoutError extends TrutoError {
  constructor(message = 'Request timed out') {
    super(
      message,
      408, // Request Timeout
      'Request Timeout'
    )
    this.name = 'TrutoTimeoutError'
  }
}
