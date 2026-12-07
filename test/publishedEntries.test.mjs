// The package's published entries, checked against the built dist
// (`yarn test` builds first): every path package.json points to exists, Node
// loads each entry by the package's own name, and TypeScript resolves the
// `./unified` types through `exports`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const require = createRequire(import.meta.url)

function targets(value) {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(targets)
  if (value && typeof value === 'object')
    return Object.values(value).flatMap(targets)
  return []
}

test('every path in exports, typesVersions, main, module and types exists', () => {
  const paths = [
    ...targets(pkg.exports),
    ...targets(pkg.typesVersions),
    pkg.main,
    pkg.module,
    pkg.types,
  ]
  assert.ok(paths.some(p => p.includes('unified')))
  const missing = paths.filter(p => !existsSync(new URL(p, `file://${root}/`)))
  assert.deepEqual(missing, [])
})

test('./unified has types, import, require and default conditions', () => {
  assert.deepEqual(Object.keys(pkg.exports['./unified']), [
    'types',
    'import',
    'require',
    'default',
  ])
})

test('Node can import and require ./unified, which has no values', async () => {
  const esm = await import('@truto/truto-ts-sdk/unified')
  assert.deepEqual(Object.keys(esm), [])
  const cjs = require('@truto/truto-ts-sdk/unified')
  assert.deepEqual(Object.keys(cjs), [])
})

test('TypeScript resolves both entries through exports (node16)', () => {
  const tsc = require.resolve('typescript/bin/tsc')
  try {
    execFileSync(process.execPath, [tsc, '-p', 'test/fixtures/consumer'], {
      cwd: root,
      encoding: 'utf8',
    })
  } catch (err) {
    assert.fail(`tsc failed:\n${err.stdout}${err.stderr}`)
  }
})
