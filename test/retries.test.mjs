// Which failed calls are sent again, when, and what the error says. Runs
// against the built package (`yarn test` builds first).
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import TrutoApi, { TrutoError, TrutoTimeoutError } from '../dist/module.js'

const BASE = 'https://api.example.test'
const ACCOUNT = 'a1'
const UNCLEAR =
  'This write may have gone through, so the record may already exist. Check before you send it again.'

const real = {
  fetch: globalThis.fetch,
  Request: globalThis.Request,
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  now: Date.now,
}
afterEach(() => {
  globalThis.fetch = real.fetch
  globalThis.Request = real.Request
  globalThis.setTimeout = real.setTimeout
  globalThis.clearTimeout = real.clearTimeout
  Date.now = real.now
})

/** A clock that jumps to the next timer once nothing else is left to run. */
function holdClock() {
  const start = Date.parse('2026-01-01T00:00:00Z')
  let now = start
  let nextId = 1
  const timers = new Map()
  Date.now = () => now
  globalThis.setTimeout = (fn, ms = 0) => {
    // As the real one: a delay past 2^31 - 1 ms fires at once.
    const delay = ms > 2 ** 31 - 1 ? 1 : Math.max(0, ms)
    timers.set(nextId, { at: now + delay, fn })
    return nextId++
  }
  globalThis.clearTimeout = id => timers.delete(id)
  return {
    seconds: () => (now - start) / 1000,
    async run(promise) {
      let outcome
      promise.then(
        value => (outcome = { value }),
        error => (outcome = { error })
      )
      for (;;) {
        for (let i = 0; i < 20 && !outcome; i++) await new Promise(setImmediate)
        if (outcome) return outcome
        const [id, timer] =
          [...timers].sort(([, a], [, b]) => a.at - b.at)[0] ?? []
        assert.ok(timer, 'the call waits for nothing')
        timers.delete(id)
        now = Math.max(now, timer.at)
        timer.fn()
      }
    },
  }
}

const json = (status, body = {}, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    statusText: `Status ${status}`,
    headers: { 'content-type': 'application/json', ...headers },
  })
const broken = () => {
  throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
}
/** The headers and half a body came back, then the connection broke. */
const cut = () =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"id":'))
        controller.error(new TypeError('terminated'))
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )

/**
 * Makes one call. The API gives `answers` in turn, and the last one again.
 * Says at which second each request went out.
 */
async function send(call, answers, options = {}) {
  const clock = holdClock()
  const sentAt = []
  const requests = []
  globalThis.fetch = async (url, init) => {
    if (init?.signal?.aborted) throw init.signal.reason
    sentAt.push(clock.seconds())
    requests.push({ url: String(url), ...init })
    const answer = answers[Math.min(sentAt.length, answers.length) - 1]
    return typeof answer === 'function' ? answer(init) : json(answer)
  }
  const truto = new TrutoApi({ token: 'x', baseUrl: BASE, ...options })
  const outcome = await clock.run(Promise.resolve().then(() => call(truto)))
  return { ...outcome, sentAt, requests, took: clock.seconds() }
}

const unified = {
  unified_model: 'crm',
  resource: 'contacts',
  integrated_account_id: ACCOUNT,
}
const proxy = { resource: 'contacts', integrated_account_id: ACCOUNT }
const KEY = { headers: { 'idempotency-key': 'k1' } }
const SAFE = { safeToRetry: true }

const create = init => t => t.unifiedApi.create({ name: 'A' }, unified, init)
const read = init => t => t.unifiedApi.get('c1', unified, init)

const UNCLEAR_ANSWERS = [
  ['408', 408],
  ['502', 502],
  ['503', 503],
  ['504', 504],
  ['a broken connection', broken],
  ['a connection that breaks in the answer', cut],
]

const WRITES = [
  ['unifiedApi.create', create()],
  ['unifiedApi.update', t => t.unifiedApi.update('c1', {}, unified)],
  ['unifiedApi.delete', t => t.unifiedApi.delete('c1', unified)],
  [
    'unifiedApi.customMethod merge',
    t => t.unifiedApi.customMethod('merge', {}, unified),
  ],
  ['proxyApi.create', t => t.proxyApi.create({}, proxy)],
  ['proxyApi.update', t => t.proxyApi.update('c1', {}, proxy)],
  ['proxyApi.delete', t => t.proxyApi.delete('c1', proxy)],
  [
    'proxyApi.customMethod send',
    t => t.proxyApi.customMethod('send', {}, proxy),
  ],
  ['customApi.post', t => t.customApi.post('sync', { a: 1 })],
  ['customApi.put', t => t.customApi.put('sync', { a: 1 })],
  ['customApi.patch', t => t.customApi.patch('sync', { a: 1 })],
  ['customApi.delete', t => t.customApi.delete('sync')],
  ['mcp.callTool', t => t.mcp.callTool('tok', 'create_contact', {})],
  [
    'batchRequest.create',
    t =>
      t.batchRequest.create({ integrated_account_id: ACCOUNT, resources: [] }),
  ],
  ['datastore.test', t => t.datastore.test('d1', 'write', {})],
  ['webhook.create', t => t.webhook.create({ target_url: 'x' })],
  [
    'apiClient.request with a method in small letters',
    t => t.apiClient.request('/proxy/contacts', { method: 'post' }),
  ],
]

const READS = [
  ['unifiedApi.get', read()],
  ['unifiedApi.list', t => t.unifiedApi.list(unified).next()],
  [
    'unifiedApi.customMethod list',
    t => t.unifiedApi.customMethod('list', {}, unified),
  ],
  ['proxyApi.get', t => t.proxyApi.get('c1', proxy)],
  ['proxyApi.list', t => t.proxyApi.list(proxy).next()],
  [
    'proxyApi.customMethod download',
    t => t.proxyApi.customMethod('download', {}, proxy),
  ],
  ['proxyApi.customMethod get', t => t.proxyApi.customMethod('get', {}, proxy)],
  ['customApi.get', t => t.customApi.get('report')],
  ['mcp.initialize', t => t.mcp.initialize('tok', 'me', '1')],
  ['mcp.listTools', t => t.mcp.listTools('tok')],
  [
    'apiClient.request HEAD',
    t => t.apiClient.request('/ping', { method: 'HEAD' }),
  ],
]

/** The second request went out after about `seconds`, up to a quarter more. */
function assertWaited(sentAt, waits) {
  assert.equal(sentAt.length, waits.length + 1, `sent at ${sentAt}`)
  waits.forEach((seconds, i) => {
    const waited = sentAt[i + 1] - sentAt[i]
    assert.ok(
      waited >= seconds && waited <= seconds * 1.25,
      `wait ${i + 1} was ${waited} s, not about ${seconds} s`
    )
  })
}

for (const [answer, reply] of UNCLEAR_ANSWERS) {
  test(`a create goes out once after ${answer}, and the error says to check`, async () => {
    const { sentAt, error } = await send(create(), [reply])
    assert.deepEqual(sentAt, [0])
    assert.ok(error.message.endsWith(UNCLEAR), error.message)
    // What an agent framework gives the model.
    const seen = JSON.parse(JSON.stringify(error))
    assert.equal(seen.truto_write_result, 'unclear')
    assert.equal(seen.truto_write_message, UNCLEAR)
    if (typeof reply === 'number') {
      assert.ok(error instanceof TrutoError)
      assert.equal(error.statusCode, reply)
      assert.equal(error.statusText, `Status ${reply}`)
      assert.equal(error.message, `Status ${reply}. ${UNCLEAR}`)
    } else {
      assert.equal(error.name, 'TypeError')
    }
  })

  test(`a read goes out again after ${answer}, with a growing wait`, async () => {
    const { sentAt, error, took } = await send(read({ maxRetries: 4 }), [reply])
    assertWaited(sentAt, [1, 2, 4])
    assert.equal(took, sentAt.at(-1), 'no wait after the last try')
    assert.ok(!error.message.includes(UNCLEAR))
    assert.equal(error.truto_write_result, undefined)
  })
}

for (const [name, call] of WRITES) {
  test(`${name} goes out once after a 502 and a broken connection`, async () => {
    assert.equal((await send(call, [502])).sentAt.length, 1)
    assert.equal((await send(call, [broken])).sentAt.length, 1)
  })
}

for (const [name, call] of READS) {
  test(`${name} is a read: it goes out again after a 502`, async () => {
    const ok = () => json(200, { result: [], next_cursor: null })
    const { sentAt, value } = await send(call, [502, broken, ok])
    assertWaited(sentAt, [1, 2])
    assert.ok(value)
  })
}

for (const [name, call] of [
  ['create', create],
  ['read', read],
]) {
  for (const status of [429, 425]) {
    const after = value => () => json(status, {}, { 'retry-after': value })

    test(`a ${name} goes out again after ${status}, when Retry-After says`, async () => {
      const { sentAt, value } = await send(call(), [after('7'), 200])
      assert.deepEqual(sentAt, [0, 7])
      assert.ok(value)
    })

    test(`a ${name} after ${status} with no Retry-After waits defaultRetryAfter`, async () => {
      assert.deepEqual((await send(call(), [status, 200])).sentAt, [0, 10])
      assert.deepEqual(
        (await send(call({ defaultRetryAfter: 3 }), [status, 200])).sentAt,
        [0, 3]
      )
      assert.deepEqual(
        (await send(call({ defaultRetryAfter: 0 }), [status, 200])).sentAt,
        [0, 0]
      )
      assert.deepEqual(
        (await send(call({ defaultRetryAfter: NaN }), [status, 200])).sentAt,
        [0, 10]
      )
    })

    test(`a ${name} after ${status} is sent once with maxRetries: 0`, async () => {
      const { sentAt, error } = await send(call({ maxRetries: 0 }), [status, 200])
      assert.deepEqual(sentAt, [0])
      assert.equal(error.statusCode, status)
    })

    test(`a ${name} after ${status} keeps default retry limit for NaN`, async () => {
      const { sentAt, error } = await send(call({ maxRetries: NaN }), [status])
      assert.deepEqual(sentAt, [0, 10, 20])
      assert.equal(error.statusCode, status)
    })

    test(`a ${name} after ${status} follows a Retry-After of 0, a date and a past date`, async () => {
      for (const [value, second] of [
        ['0', 0],
        ['Thu, 01 Jan 2026 00:00:20 GMT', 20],
        ['Wed, 31 Dec 2025 00:00:00 GMT', 0],
      ]) {
        const { sentAt } = await send(call(), [after(value), 200])
        assert.deepEqual(sentAt, [0, second], value)
      }
    })

    test(`a ${name} is not sent again when ${status} asks for more than a day`, async () => {
      assert.deepEqual(
        (await send(call(), [after('86400'), 200])).sentAt,
        [0, 86400]
      )
      for (const value of ['86401', '99999999']) {
        const { sentAt, error } = await send(call(), [after(value), 200])
        assert.deepEqual(sentAt, [0], value)
        assert.equal(error.statusCode, status)
        assert.equal(error.message, `Status ${status}`)
      }
    })
  }

  test(`a ${name} after 409 goes out again at once, as before`, async () => {
    assert.deepEqual((await send(call(), [409])).sentAt, [0, 0, 0])
  })
}

test('a create that gets a 429 each time throws that 429, with no text about a record', async () => {
  const { sentAt, error, took } = await send(create(), [429])
  assert.deepEqual(sentAt, [0, 10, 20])
  assert.equal(took, 20, 'no wait after the last try')
  assert.equal(error.message, 'Status 429')
  assert.equal(error.truto_write_result, undefined)
})

test('a create whose app wrote before a 429 is repeated, and noRetry avoids it', async () => {
  // The call makes two requests to the app: the first one writes, and the app
  // turns the second one away. The answer does not say so.
  const app = () => {
    const made = []
    return { made, answer: () => (made.push('contact'), json(429)) }
  }
  const repeated = app()
  await send(create(), [repeated.answer])
  assert.equal(repeated.made.length, 3, 'the limit the README names')
  const once = app()
  await send(create({ noRetry: true }), [once.answer])
  assert.equal(once.made.length, 1)
})

test('a read follows a short Retry-After on a 503, and gives up on a long one', async () => {
  const after = value => () => json(503, {}, { 'retry-after': value })
  assert.deepEqual((await send(read(), [after('5'), 200])).sentAt, [0, 5])
  assert.deepEqual((await send(read(), [after('60'), 200])).sentAt, [0, 60])
  const { sentAt, error } = await send(read(), [after('61'), 200])
  assert.deepEqual(sentAt, [0])
  assert.equal(error.statusCode, 503)
})

test('the wait of a read stops growing at 30 s', async () => {
  const { sentAt } = await send(read({ maxRetries: 8 }), [502])
  assert.equal(sentAt.length, 8)
  assert.equal(sentAt[7] - sentAt[6], 30)
})

test("a create marked unclear by Truto's answer is not sent again, whatever the status", async () => {
  for (const status of [429, 425, 409]) {
    const marked = () => json(status, { truto_write_result: 'unclear' })
    const { sentAt, error } = await send(create(), [marked, 200])
    assert.deepEqual(sentAt, [0], String(status))
    assert.equal(error.message, `Status ${status}. ${UNCLEAR}`)
  }
})

test('retryStatusCodes cannot make an unclear write go out again; safeToRetry can', async () => {
  const codes = { retryStatusCodes: [500, 502, 423] }
  assert.equal((await send(create(codes), [502])).sentAt.length, 1)
  const unclear = await send(create(codes), [500])
  assert.equal(unclear.sentAt.length, 1)
  assert.ok(unclear.error.message.endsWith(UNCLEAR))
  // A refusal the caller names is still sent again.
  assert.deepEqual((await send(create(codes), [423])).sentAt, [0, 0, 0])
  assertWaited(
    (await send(create({ ...codes, ...SAFE }), [500])).sentAt,
    [1, 2]
  )
  assertWaited((await send(read(codes), [500])).sentAt, [1, 2])
})

test('safeToRetry: true repeats a custom API search, and false takes a list for a write', async () => {
  const search = t => t.customApi.post('search', { q: 1 }, undefined, SAFE)
  const { sentAt, error, requests } = await send(search, [502])
  assertWaited(sentAt, [1, 2])
  assert.equal(error.message, 'Status 502')
  assert.equal(requests[2].body, '{"q":1}')

  const list = t =>
    t.proxyApi.customMethod('list', {}, proxy, { safeToRetry: false })
  const once = await send(list, [502])
  assert.equal(once.sentAt.length, 1)
  assert.ok(once.error.message.endsWith(UNCLEAR))
})

test('every POST that is one call takes options', async () => {
  const batch = { integrated_account_id: ACCOUNT, resources: [] }
  for (const [name, call] of [
    ['batchRequest', t => t.batchRequest.create(batch, undefined, SAFE)],
    ['custom put', t => t.customApi.put('s', {}, undefined, SAFE)],
    ['custom patch', t => t.customApi.patch('s', {}, undefined, SAFE)],
    ['custom delete', t => t.customApi.delete('s', undefined, SAFE)],
    ['mcp.callTool', t => t.mcp.callTool('tok', 'find', {}, undefined, SAFE)],
    ['datastore.test', t => t.datastore.test('d1', 'read', {}, SAFE)],
  ]) {
    assertWaited((await send(call, [502])).sentAt, [1, 2], name)
  }
  const off = { noRetry: true }
  for (const call of [
    t => t.customApi.get('s', undefined, off),
    t => t.mcp.initialize('tok', 'me', '1', undefined, off),
    t => t.mcp.listTools('tok', undefined, off),
  ]) {
    assert.equal((await send(call, [502])).sentAt.length, 1)
  }
})

test('noRetry on the client turns every repeat off, and one call can turn it on', async () => {
  const off = { noRetry: true }
  for (const reply of [429, 409, 502, broken]) {
    assert.equal((await send(read(), [reply], off)).sentAt.length, 1)
    assert.equal((await send(create(), [reply], off)).sentAt.length, 1)
  }
  const on = await send(read({ noRetry: false }), [429, 200], off)
  assert.deepEqual(on.sentAt, [0, 10])
})

test('a create with noRetry still says that it may have gone through', async () => {
  const { sentAt, error } = await send(create({ noRetry: true }), [502])
  assert.equal(sentAt.length, 1)
  assert.equal(error.message, `Status 502. ${UNCLEAR}`)
})

test('webhook.test keeps its own error: it makes no record', async () => {
  const { sentAt, error } = await send(t => t.webhook.test({ id: 'w1' }), [502])
  assert.equal(sentAt.length, 1)
  assert.equal(error.message, 'Status 502')
  assert.equal(error.truto_write_result, undefined)
})

test('a call past its time limit is not sent again; a create says to check', async () => {
  const hangs = () => new Promise(() => {})
  const late = await send(read(), [hangs])
  assert.deepEqual([late.sentAt.length, late.took], [1, 30])
  assert.equal(late.error.message, 'Request timed out')
  const { sentAt, error } = await send(create(KEY), [hangs])
  assert.equal(sentAt.length, 1)
  assert.ok(error instanceof TrutoTimeoutError)
  assert.ok(error.message.startsWith(`Request timed out. ${UNCLEAR}`))
})

test('a cancelled create throws the very error of the cancel, unchanged', async () => {
  for (const reason of [undefined, new Error('the user left')]) {
    const stop = new AbortController()
    const cancelled = () => {
      stop.abort(reason)
      throw stop.signal.reason
    }
    const { sentAt, error } = await send(create({ signal: stop.signal }), [
      cancelled,
    ])
    assert.equal(sentAt.length, 1)
    assert.equal(error, stop.signal.reason)
    assert.ok(!error.message.includes(UNCLEAR))
    assert.equal(error.truto_write_result, undefined)
  }
})

test('a cancel ends the wait for the next try', async () => {
  const stop = new AbortController()
  const { sentAt, error, took } = await send(
    t => {
      setTimeout(() => stop.abort(), 2000)
      return create({ signal: stop.signal })(t)
    },
    [429]
  )
  assert.deepEqual([sentAt, took], [[0], 2])
  assert.equal(error, stop.signal.reason)
})

/** Makes one call with the real `fetch`, and counts how often it was asked. */
async function sendForReal(call, options) {
  let tries = 0
  globalThis.fetch = (...args) => {
    tries++
    return real.fetch(...args)
  }
  const truto = new TrutoApi({ token: 'x', ...options })
  const outcome = await call(truto).then(
    value => ({ value }),
    error => ({ error })
  )
  return { ...outcome, tries }
}

const stream = () =>
  new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"name":"A"}'))
      controller.close()
    },
  })
async function* generated() {
  yield new TextEncoder().encode('{"name":"A"}')
}
const post = init => t =>
  t.apiClient.request('/proxy/contacts', { method: 'POST', ...init })

for (const [name, call, options] of [
  ['a GET with a body', t => t.apiClient.request('/a', { body: { a: 1 } })],
  ['a HEAD with a body', post({ method: 'HEAD', body: 'a' })],
  ['a bad method', post({ method: 'PO ST' })],
  ['a method that fetch forbids', post({ method: 'TRACE' })],
  ['a bad header value', create({ headers: { 'x-a': 'a\nb' } })],
  ['a bad header name', create({ headers: { 'x a': 'a' } })],
  ['a token with a line break', create(), { token: 'x\ny' }],
  ['a base address with no https://', create(), { baseUrl: 'api.test' }],
  ['a base address with a port only', read(), { baseUrl: 'localhost:3000' }],
  ['a name and password in the address', create(), { baseUrl: 'http://a:b@c' }],
  ['a stream with no duplex', post({ body: stream() })],
  ['a generator with no duplex', post({ body: generated() })],
  ['a signal that is none', create({ signal: {} })],
]) {
  test(`${name} never leaves: it throws at once, as fetch says it`, async () => {
    const { error, tries } = await sendForReal(call, {
      baseUrl: 'http://127.0.0.1:1',
      ...options,
    })
    assert.equal(tries, 1)
    assert.ok(error instanceof TypeError, String(error))
    assert.ok(!error.message.includes(UNCLEAR), error.message)
    assert.equal(error.truto_write_result, undefined)
  })
}

test('a stream that can be sent arrives whole, and a hang-up after it is unclear', async t => {
  const got = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    got.push(text)
    if (req.url.includes('hang-up')) return req.socket.destroy()
    res.setHeader('content-type', 'application/json')
    res.end('{"id":"c1"}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const options = { baseUrl: `http://127.0.0.1:${server.address().port}` }
  for (const body of [stream, generated]) {
    const sent = await sendForReal(
      post({ body: body(), duplex: 'half' }),
      options
    )
    assert.deepEqual(sent, { value: { id: 'c1' }, tries: 1 })
    const lost = await sendForReal(
      t =>
        t.apiClient.request('/hang-up', {
          method: 'POST',
          body: body(),
          duplex: 'half',
        }),
      options
    )
    assert.equal(lost.tries, 1)
    assert.ok(lost.error.message.endsWith(UNCLEAR), lost.error.message)
  }
  assert.deepEqual(got, Array(4).fill('{"name":"A"}'))
})

/** A real server on this computer; `answer` gets each request once it is read. */
async function serve(t, answer) {
  const got = []
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    got.push(`${req.method} ${req.url} ${text}`.trim())
    answer(req, res)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  return { got, baseUrl: `http://127.0.0.1:${server.address().port}` }
}

test('a call whose body is a stream is sent once, and throws the error of its answer', async t => {
  const { got, baseUrl } = await serve(t, (req, res) => {
    res.writeHead(Number(req.url.slice(1)), {
      'content-type': 'application/json',
      'retry-after': '0',
    })
    res.end('{"message":"no"}')
  })
  const node = () => Readable.from([Buffer.from('{"name":"A"}')])
  const calls = [429, 425, 409, 502].flatMap(status =>
    [stream, generated, node].map(body => ({ status, body }))
  )
  for (const { status, body } of calls) {
    const { error, tries } = await sendForReal(
      t =>
        t.apiClient.request(`/${status}`, {
          method: 'POST',
          body: body(),
          duplex: 'half',
          safeToRetry: true,
        }),
      { baseUrl }
    )
    assert.ok(error instanceof TrutoError, String(error))
    assert.deepEqual([error.statusCode, tries], [status, 1])
  }
  assert.deepEqual(
    got,
    calls.map(({ status }) => `POST /${status} {"name":"A"}`)
  )
})

test('a relative base address, as in a browser: a broken write is unclear, a broken read goes again', async t => {
  const { got, baseUrl: page } = await serve(t, req => req.socket.destroy())
  // A browser completes a relative address with the page's; Node refuses it.
  globalThis.Request = class extends real.Request {
    constructor(url, init) {
      super(new URL(url, page), init)
    }
  }
  const failed = async call => {
    globalThis.fetch = (url, init) => real.fetch(new URL(url, page), init)
    const truto = new TrutoApi({ token: 'x', baseUrl: '/api' })
    return call(truto).then(assert.fail, error => error)
  }
  const lost = await failed(create())
  assert.ok(lost.message.endsWith(UNCLEAR), lost.message)
  assert.equal(lost.truto_write_result, 'unclear')
  assert.equal(got.length, 1)
  await failed(read({ maxRetries: 2 }))
  assert.deepEqual(
    got.map(line => line.split(/[ ?]/, 2).join(' ')),
    [
      'POST /api/unified/crm/contacts',
      'GET /api/unified/crm/contacts/c1',
      'GET /api/unified/crm/contacts/c1',
    ]
  )
})

test('an answer that is not the JSON it says it is', async () => {
  const text = status => () =>
    new Response('<html>', {
      status,
      statusText: 'Bad Gateway',
      headers: { 'content-type': 'application/json' },
    })
  const failed = await send(create(), [text(502)])
  assert.ok(failed.error instanceof TrutoError)
  assert.equal(failed.error.data, undefined)
  const made = await send(create(), [text(200)])
  assert.equal(made.sentAt.length, 1)
  assert.equal(made.error.name, 'SyntaxError')
  assert.ok(made.error.message.endsWith(UNCLEAR))
  assert.equal((await send(read(), [text(200)])).sentAt.length, 1)
})

test('onRetry and onRateLimited run only when the call goes out again', async () => {
  const seen = []
  const hooks = {
    onRetry: (count, status) => seen.push(['retry', count, status]),
    onRateLimited: (seconds, count) => seen.push(['limited', seconds, count]),
  }
  await send(create(hooks), [502])
  assert.deepEqual(seen, [])
  await send(create(hooks), [429])
  assert.deepEqual(seen.splice(0), [
    ['limited', 10, 0],
    ['retry', 1, 429],
    ['limited', 10, 1],
    ['retry', 2, 429],
  ])
  await send(read(hooks), [broken, 502, 200])
  assert.deepEqual(seen, [
    ['retry', 1, undefined],
    ['retry', 2, 502],
  ])
})

/**
 * An API that keeps each answer under its Idempotency-Key as Truto does:
 * errors too, with the status, the body and the Content-Type but no other
 * header, and found by later requests only after `lag` seconds.
 */
function keepingAnswers(first, lag = 0) {
  const kept = new Map()
  let writes = 0
  return {
    writes: () => writes,
    answer: init => {
      const key = Object.entries(init.headers).find(
        ([name]) => name.toLowerCase() === 'idempotency-key'
      )?.[1]
      const old = key && kept.get(key)
      if (old && Date.now() >= old.from) return json(old.status, old.body)
      writes++
      const answer = writes === 1 ? first : { status: 200, body: { id: 'c1' } }
      if (key) kept.set(key, { ...answer, from: Date.now() + lag * 1000 })
      if (answer.lost) return broken()
      return json(answer.status, answer.body, answer.headers)
    },
  }
}

const NEW_KEY =
  ' Then use a new Idempotency-Key: the old one can return this error again for 24 hours.'

for (const [answer, reply] of UNCLEAR_ANSWERS) {
  test(`a create with a key also goes out once after ${answer}`, async () => {
    const { sentAt, error } = await send(create(KEY), [reply, 200])
    assert.deepEqual(sentAt, [0])
    assert.ok(error.message.endsWith(UNCLEAR + NEW_KEY), error.message)
  })
}

test('a create with a key and safeToRetry gets the kept answer when only the connection broke', async () => {
  const api = keepingAnswers({ status: 200, body: { id: 'c1' }, lost: true })
  const call = create({ ...KEY, ...SAFE })
  const { sentAt, value } = await send(call, [api.answer])
  assertWaited(sentAt, [1])
  assert.deepEqual(value, { id: 'c1' })
  assert.equal(api.writes(), 1)
})

test('a create with a key and safeToRetry gets a kept 502 again, and the error says to use a new key', async () => {
  const api = keepingAnswers({ status: 502, body: {} })
  const call = create({ ...KEY, ...SAFE })
  const { sentAt, error } = await send(call, [api.answer])
  assertWaited(sentAt, [1, 2])
  assert.equal(api.writes(), 1)
  assert.equal(error.message, `Status 502. ${UNCLEAR}${NEW_KEY}`)
})

test('a create with a key gets a kept 429 again, without its Retry-After', async () => {
  const api = keepingAnswers({
    status: 429,
    body: {},
    headers: { 'retry-after': '2' },
  })
  const { sentAt, error } = await send(create(KEY), [api.answer])
  assert.deepEqual(sentAt, [0, 2, 12])
  assert.equal(api.writes(), 1)
  assert.equal(error.message, 'Status 429')
})

test('a create with a key runs again when its answer is not kept yet: only safeToRetry allows it', async () => {
  const kept = () => keepingAnswers({ status: 502, body: {} }, 60)
  const repeated = kept()
  const call = create({ ...KEY, ...SAFE })
  const { sentAt, value } = await send(call, [repeated.answer])
  assertWaited(sentAt, [1])
  assert.deepEqual(value, { id: 'c1' })
  assert.equal(repeated.writes(), 2, 'the README warns about this one')
  const once = kept()
  await send(create(KEY), [once.answer])
  assert.equal(once.writes(), 1)
})

test('only where Truto reads the key does the error ask for a new one', async () => {
  const batch = { integrated_account_id: ACCOUNT, resources: [] }
  for (const call of [
    t => t.unifiedApi.update('c1', {}, unified, KEY),
    t => t.unifiedApi.customMethod('merge', {}, unified, KEY),
    t => t.proxyApi.create({}, proxy, { headers: { 'Idempotency-Key': 'k' } }),
    t => t.batchRequest.create(batch, undefined, KEY),
  ]) {
    const { sentAt, error } = await send(call, [502])
    assert.equal(sentAt.length, 1)
    assert.ok(error.message.endsWith(UNCLEAR + NEW_KEY), error.message)
  }
  for (const call of [
    t => t.unifiedApi.delete('c1', unified, KEY),
    t => t.customApi.post('s', {}, undefined, KEY),
    t => t.apiClient.create('webhook', {}, undefined, KEY),
    create({ headers: { 'Idempotency-Key': '' } }),
  ]) {
    const { sentAt, error } = await send(call, [502])
    assert.equal(sentAt.length, 1)
    assert.ok(error.message.endsWith(UNCLEAR), error.message)
  }
  // A read makes no record, so its error does not ask to check for one.
  const list = t =>
    t.proxyApi.customMethod('list', {}, proxy, { ...KEY, ...SAFE })
  assert.equal((await send(list, [502])).error.message, 'Status 502')
})

test('a create with a key and safeToRetry that ends in a clear error after an unclear one still says to check', async () => {
  const { error } = await send(create({ ...KEY, ...SAFE }), [502, 400])
  assert.equal(error.statusCode, 400)
  assert.ok(error.message.includes(UNCLEAR))
})

test('a real server that takes a create and hangs up gets it once; a read twice', async t => {
  const got = []
  const server = createServer((req, res) => {
    req.resume().on('end', () => {
      got.push(req.method)
      if (got.filter(method => method === req.method).length === 1) {
        req.socket.destroy()
        return
      }
      res.setHeader('content-type', 'application/json')
      res.end('{"id":"c1"}')
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const truto = new TrutoApi({
    token: 'x',
    baseUrl: `http://127.0.0.1:${server.address().port}`,
  })
  await assert.rejects(create()(truto), err => err.message.endsWith(UNCLEAR))
  assert.deepEqual(got, ['POST'])
  assert.deepEqual(await read()(truto), { id: 'c1' })
  assert.deepEqual(got, ['POST', 'GET', 'GET'])
})
