// The unified model type generator, run on a small fixture spec.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import yaml from 'js-yaml'
import {
  generate,
  replaceExportBlock,
} from '../scripts/generate-unified-types.mjs'

const spec = yaml.load(
  readFileSync(new URL('./fixtures/unified-openapi.yml', import.meta.url), 'utf8')
)
const code = generate(spec, { source: 'fixture' })

test('one interface per resource and per write method body', () => {
  const names = [...code.matchAll(/^export interface (\w+)/gm)].map(m => m[1])
  assert.deepEqual(names, [
    'CiCdPipelines',
    'CrmContacts',
    'CrmContactsCreate',
    'CrmContactsSearch',
    'CrmContactsUpdate',
    'UnifiedModels',
  ])
})

test('skips schemas that are not unified resources', () => {
  assert.doesNotMatch(code, /IntegratedAccount/)
})

test('required fields are required; others optional and nullable', () => {
  assert.match(code, /^  id: string$/m)
  assert.match(code, /^  first_name\?: string \| null$/m)
})

test('enums keep their values and accept other strings', () => {
  assert.match(
    code,
    /status\?: "active" \| "archived" \| \(string & \{\}\) \| null/
  )
})

test('request bodies make every field optional', () => {
  const create = code.split('export interface CrmContactsCreate')[1]
  assert.match(create, /^  first_name\?: string \| null$/m)
})

test('a comment cannot be closed by a description', () => {
  assert.match(code, /\*\\\/ stays in the comment/)
})

test('the lookup map lists methods and bodies', () => {
  assert.match(
    code,
    /methods: "create" \| "delete" \| "get" \| "list" \| "search" \| "update"/
  )
  assert.match(
    code,
    /bodies: \{ create: CrmContactsCreate; search: CrmContactsSearch; update: CrmContactsUpdate \}/
  )
  assert.match(code, /"ci-cd": \{/)
})

test('the output has no runtime code', () => {
  const statements = code
    .split('\n')
    .filter(l => /^(export )?(const|let|var|function|class|enum) /.test(l))
  assert.deepEqual(statements, [])
})

test('replaces the export block in src/index.ts', () => {
  const index = [
    'export { Cursor } from "./pagination"',
    '// BEGIN generated unified model exports',
    'stale',
    '// END generated unified model exports',
    'export type { X } from "./x"',
  ].join('\n')
  const out = replaceExportBlock(index, code)
  assert.match(out, /^export \{ Cursor \}/)
  assert.match(out, /export type \{ X \} from "\.\/x"$/)
  assert.doesNotMatch(out, /stale/)
  assert.match(out, /^  CrmContactsCreate,$/m)
  assert.throws(() => replaceExportBlock('no markers', code))
})

test('fails on a spec with no unified resources', () => {
  assert.throws(() => generate({ paths: {}, components: { schemas: {} } }))
})
