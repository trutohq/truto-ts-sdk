// The MCP server calls on integratedAccount, run against the built package:
// each sends the verb, path and body Truto's routes take
// (/integrated-account/{id}/mcp and /integrated-account/{id}/mcp/{mcp_id}).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import TrutoApi from '../dist/module.js'

const BASE = 'https://api.example.test'

function recordFetch(body = '{}') {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({
      url: String(url),
      method: init?.method,
      body: init?.body,
      contentType: init?.headers?.['Content-Type'],
    })
    return new Response(body, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  return calls
}

const truto = () => new TrutoApi({ token: 'x', baseUrl: BASE })

test('createMcpServer posts the name and config as JSON', async () => {
  const answer = { id: 'm1', name: 'Read only', token: 't', url: 'u' }
  const calls = recordFetch(JSON.stringify(answer))
  const body = {
    name: 'Read only',
    config: { methods: ['read'], per_ip_limit: { requests: 60, period: 60 } },
    expires_at: '2027-01-01T00:00:00.000Z',
  }
  const result = await truto().integratedAccount.createMcpServer('a1', body)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].url, `${BASE}/integrated-account/a1/mcp`)
  assert.equal(calls[0].contentType, 'application/json')
  assert.deepEqual(JSON.parse(calls[0].body), body)
  assert.deepEqual(result, answer)
})

test('listMcpServers gets one page of the account servers', async () => {
  const page = { result: [{ id: 'm1' }], next_cursor: null }
  const calls = recordFetch(JSON.stringify(page))
  const result = await truto().integratedAccount.listMcpServers('a1')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].url, `${BASE}/integrated-account/a1/mcp`)
  assert.equal(calls[0].body, undefined)
  assert.deepEqual(result, page)
})

test('getMcpServer gets one server by both ids', async () => {
  const calls = recordFetch('{"id":"m1"}')
  const result = await truto().integratedAccount.getMcpServer('a1', 'm1')
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].url, `${BASE}/integrated-account/a1/mcp/m1`)
  assert.deepEqual(result, { id: 'm1' })
})

test('updateMcpServer patches only the fields given', async () => {
  const calls = recordFetch('{"id":"m1"}')
  await truto().integratedAccount.updateMcpServer('a1', 'm1', {
    config: { tool_exposure: 'discovery' },
  })
  assert.equal(calls[0].method, 'PATCH')
  assert.equal(calls[0].url, `${BASE}/integrated-account/a1/mcp/m1`)
  assert.deepEqual(JSON.parse(calls[0].body), {
    config: { tool_exposure: 'discovery' },
  })
})

test('deleteMcpServer deletes by both ids and returns the id', async () => {
  const calls = recordFetch('{"id":"m1"}')
  const result = await truto().integratedAccount.deleteMcpServer('a1', 'm1')
  assert.equal(calls[0].method, 'DELETE')
  assert.equal(calls[0].url, `${BASE}/integrated-account/a1/mcp/m1`)
  assert.equal(calls[0].body, undefined)
  assert.deepEqual(result, { id: 'm1' })
})

test('the ids are encoded, so one cannot reach another path', async () => {
  const calls = recordFetch()
  await truto().integratedAccount.getMcpServer('a/../b', 'm?x=1')
  assert.equal(
    calls[0].url,
    `${BASE}/integrated-account/a%2F..%2Fb/mcp/m%3Fx%3D1`
  )
})

test('query parameters go on the address', async () => {
  const calls = recordFetch('{"result":[],"next_cursor":null}')
  await truto().integratedAccount.listMcpServers('a1', { truto_x: 'y' })
  assert.equal(calls[0].url, `${BASE}/integrated-account/a1/mcp?truto_x=y`)
})
