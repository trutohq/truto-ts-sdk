import { get, isArray, isPlainObject } from 'lodash-es'
import pTimeout, { TimeoutError } from 'p-timeout'
import qs from 'qs'
import packageJson from '../package.json'
import { markUnclearWrite, TrutoError, TrutoTimeoutError } from './errors'
import {
  CallTraits,
  Failure,
  mayHaveWritten,
  retryRules,
  secondsUntilRetry,
  wait,
} from './retryPolicy'

export type ApiClientOptions = {
  baseUrl?: string
  token: string
  // Added after the SDK's own name in the User-Agent, for a package built on
  // this SDK to name itself: 'langchain-toolset/0.1.8'.
  userAgentSuffix?: string
  // Sends every call once: no call is repeated unless it says `noRetry: false`.
  noRetry?: boolean
}

export type ApiClientRequestOptions = {
  retryStatusCodes?: number[]
  defaultRetryAfter?: number
  maxRetries?: number
  timeout?: number
  headers?: Record<string, string>
  onRetry?: (retryCount: number, statusCode?: number) => void
  onRateLimited?: (retryAfter: number, retryCount: number) => void
  /** Sends the call once, whatever the answer. */
  noRetry?: boolean
  /**
   * True: sending the call twice does no harm (a search that is a POST), so
   * it is repeated like a read. False: treat it as a write. Not set: `GET` is
   * a read, and so is a method named `list`, `get` or `download`.
   */
  safeToRetry?: boolean
}

export class ApiClient {
  private baseUrl: string
  private token: string
  private userAgent: string
  private noRetry: boolean

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl || 'https://api.truto.one'
    this.token = options.token
    this.noRetry = !!options.noRetry
    const suffix = options.userAgentSuffix?.trim()
    this.userAgent = suffix
      ? `truto-ts-sdk/${packageJson.version} ${suffix}`
      : `truto-ts-sdk/${packageJson.version}`
  }

  async parseResponseBody<T>(response: Response): Promise<T> {
    if (response.status === 204) {
      return {} as T
    }

    const contentType = response.headers.get('content-type')

    if (contentType?.includes('json')) {
      return response.json() as unknown as T
    }

    return response.blob() as unknown as T
  }

  public async request<T>(
    endpoint: string,
    init?: ApiClientRequestOptions & Record<string, unknown>,
    traits: CallTraits = {}
  ): Promise<T> {
    const timeout = init?.timeout || 30
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${this.token}`,
      ...(init?.headers as Record<string, string>),
      'User-Agent': this.userAgent,
    }

    if (isPlainObject(init?.body) || isArray(init?.body)) {
      headers['Content-Type'] = 'application/json'
      init = {
        ...init,
        body: init?.body ? JSON.stringify(init?.body) : undefined,
      }
    }

    const url = joinUrl(this.baseUrl, endpoint)
    const signal = init?.signal as AbortSignal | undefined
    const rules = retryRules(
      endpoint,
      headers,
      { ...init, noRetry: init?.noRetry ?? this.noRetry },
      traits
    )
    // A repeat can fail in a clear way after a try that did not.
    let unclearWrite = false

    for (let tries = 1; ; tries++) {
      let error: unknown
      let failure: Failure
      const request = { ...init, headers }
      // Asked before the send for a stream, because the send uses it up.
      const refused = isStream(init?.body) && !canBeSent(url, request)

      try {
        const response = await pTimeout(fetch(url, request), {
          milliseconds: timeout * 1000,
        })
        if (response.ok) {
          return await this.parseResponseBody<T>(response)
        }
        const data = await this.readErrorBody(response, timeout, signal)
        error = new TrutoError(
          response.statusText,
          response.status,
          response.statusText,
          response,
          data
        )
        failure = {
          status: response.status,
          retryAfter: response.headers.get('retry-after'),
          marked: get(data, 'truto_write_result') === 'unclear',
        }
      } catch (err) {
        // Cancelled by the caller. A cancel's error can be one object for many
        // calls, so it is never changed.
        if (signal?.aborted) throw err
        const timedOut = err instanceof TimeoutError
        error = timedOut ? new TrutoTimeoutError() : err
        failure = {
          final: timedOut || err instanceof SyntaxError,
          unsent:
            refused || (!isStream(init?.body) && !canBeSent(url, request)),
        }
      }

      unclearWrite = unclearWrite || mayHaveWritten(rules, failure)
      // The send used a stream up, so there is nothing left to send again.
      const seconds = isStream(init?.body)
        ? null
        : secondsUntilRetry(rules, failure, tries)

      if (seconds === null) {
        if (unclearWrite && !traits.noRecord) {
          markUnclearWrite(error, rules.keyed)
        }
        throw error
      }

      if (failure.status === 429) init?.onRateLimited?.(seconds, tries - 1)
      if (seconds > 0) await wait(seconds, signal)
      if (!signal?.aborted) init?.onRetry?.(tries, failure.status)
    }
  }

  /** An error's body, or undefined when it cannot be read: its status counts. */
  private async readErrorBody(
    response: Response,
    timeout: number,
    signal?: AbortSignal
  ): Promise<unknown> {
    try {
      return await pTimeout(this.parseResponseBody(response), {
        milliseconds: timeout * 1000,
      })
    } catch (err) {
      if (signal?.aborted) throw err
      return undefined
    }
  }

  public async list<T>(
    resource: string,
    queryParams?: Record<string, unknown>,
    init?: ApiClientRequestOptions
  ): Promise<{ result: T[]; next_cursor: string | null }> {
    const queryString = qs.stringify(queryParams)
    return this.request<{ result: T[]; next_cursor: string | null }>(
      `/${resource}?${queryString}`,
      init
    )
  }

  public async get<T>(
    resource: string,
    id: string,
    queryParams?: Record<string, unknown>,
    init?: ApiClientRequestOptions
  ): Promise<T> {
    const queryString = qs.stringify(queryParams)
    return this.request<T>(
      `/${resource}/${encodeURIComponent(id)}?${queryString}`,
      init
    )
  }

  public async create<T, U>(
    resource: string,
    body: U,
    queryParams?: Record<string, unknown>,
    init?: ApiClientRequestOptions
  ): Promise<T> {
    const queryString = qs.stringify(queryParams)
    return this.request<T>(`/${resource}?${queryString}`, {
      method: 'POST',
      body,
      ...init,
    })
  }

  public async update<T, U>(
    resource: string,
    id: string,
    body: U,
    queryParams?: Record<string, unknown>,
    init?: ApiClientRequestOptions
  ): Promise<T> {
    const queryString = qs.stringify(queryParams)
    return this.request<T>(
      `/${resource}/${encodeURIComponent(id)}?${queryString}`,
      {
        method: 'PATCH',
        body,
        ...init,
      }
    )
  }

  public async delete(
    resource: string,
    id: string,
    queryParams?: Record<string, unknown>,
    init?: ApiClientRequestOptions
  ): Promise<{ id: string }> {
    const queryString = qs.stringify(queryParams)
    return this.request<{ id: string }>(
      `/${resource}/${encodeURIComponent(id)}?${queryString}`,
      {
        method: 'DELETE',
        ...init,
      }
    )
  }
}

/** A body that can be sent once: a web or Node stream, or a generator. */
function isStream(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false
  return 'getReader' in body || Symbol.asyncIterator in body
}

/**
 * False when `fetch` refuses the call before it goes out: a bad address,
 * header or method, a `GET` with a body, a stream it cannot send. `fetch`
 * builds the same `Request` first, and building one reads no stream.
 */
function canBeSent(url: string, init: Record<string, unknown>): boolean {
  try {
    // A browser takes a relative address and completes it with the page's own.
    const request = new Request(url, init as RequestInit)
    return /^https?:$/.test(new URL(request.url).protocol)
  } catch {
    return false
  }
}

/**
 * `baseUrl` and `endpoint` with exactly one `/` between them. Several
 * resources passed paths with no leading `/` (`webhook/test`, `custom/…`), and
 * plain concatenation sent them to `https://api.truto.onewebhook/test`.
 */
export function joinUrl(baseUrl: string, endpoint: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${endpoint.replace(/^\/+/, '')}`
}
