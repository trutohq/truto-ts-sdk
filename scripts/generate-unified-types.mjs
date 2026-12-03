#!/usr/bin/env node
// Generates TypeScript types for Truto's unified models from Truto's OpenAPI
// spec (`GET /schema/openapi.yml`), into src/generated/unifiedModels.ts.
//
//   yarn generate:unified-types                  # fetches the public spec
//   yarn generate:unified-types ./openapi.yml    # or reads a local copy
//
// The output is committed, so consumers need nothing at build time. Types
// only: the file has no runtime code.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import yaml from 'js-yaml'

const DEFAULT_SOURCE = 'https://api.truto.one/schema/openapi.yml'
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'src', 'generated', 'unifiedModels.ts')
// The package entry re-exports every generated name in a marked block. A
// named `export type` list, as `export *` would add runtime code to dist.
const INDEX = path.join(ROOT, 'src', 'index.ts')
const BEGIN = '// BEGIN generated unified model exports'
const END = '// END generated unified model exports'

export function exportBlock(code) {
  const names = [...code.matchAll(/^export interface (\w+)/gm)]
    .map(m => m[1])
    .sort()
  return [
    BEGIN,
    'export type {',
    ...names.map(n => `  ${n},`),
    "} from './generated/unifiedModels'",
    END,
  ].join('\n')
}

export function replaceExportBlock(index, code) {
  const start = index.indexOf(BEGIN)
  const end = index.indexOf(END)
  if (start < 0 || end < start)
    throw new Error(`src/index.ts has no "${BEGIN}" ... "${END}" block`)
  return index.slice(0, start) + exportBlock(code) + index.slice(end + END.length)
}

// Methods whose request body the spec does not describe.
const NO_BODY_METHODS = new Set(['list', 'get', 'delete'])

async function loadSpec(source) {
  const text = /^https?:\/\//.test(source)
    ? await fetch(source).then(res => {
        if (!res.ok) throw new Error(`${source}: HTTP ${res.status}`)
        return res.text()
      })
    : await readFile(source, 'utf8')
  return yaml.load(text)
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/
const key = name => (IDENTIFIER.test(name) ? name : JSON.stringify(name))

function comment(lines, indent) {
  const body = lines
    .filter(Boolean)
    .flatMap(line => String(line).split('\n'))
    .map(line => line.replace(/\*\//g, '*\\/').trimEnd())
  if (!body.length) return ''
  if (body.length === 1) return `${indent}/** ${body[0]} */\n`
  return `${indent}/**\n${body.map(l => `${indent} * ${l}`.trimEnd()).join('\n')}\n${indent} */\n`
}

function literalUnion(values, base) {
  const literals = [...new Set(values.map(v => JSON.stringify(v)))]
  // The spec says a raw value comes back when no mapping fits, so the listed
  // values are known ones, not the only ones. `(string & {})` keeps them in
  // autocomplete while accepting any string.
  return [...literals, `(${base} & {})`].join(' | ')
}

function isRequired(schema, name, prop) {
  if (prop && prop.required === true) return true
  return Array.isArray(schema.required) && schema.required.includes(name)
}

class Generator {
  constructor(schemas) {
    this.schemas = schemas
  }

  type(schema, indent, ctx) {
    if (!schema || typeof schema !== 'object') return 'unknown'
    if (schema.$ref) {
      const name = String(schema.$ref).split('/').pop()
      return ctx.known.has(name) ? name : 'unknown'
    }
    const variants = schema.oneOf || schema.anyOf
    if (Array.isArray(variants) && variants.length) {
      return variants.map(v => this.type(v, indent, ctx)).join(' | ')
    }
    const t = Array.isArray(schema.type) ? schema.type : [schema.type]
    const types = t.filter(Boolean).filter(x => x !== 'null')
    if (types.length > 1) {
      return types.map(x => this.type({ ...schema, type: x }, indent, ctx)).join(' | ')
    }
    const type = types[0]
    if (Array.isArray(schema.enum) && schema.enum.length) {
      const values = schema.enum.filter(v => v !== null)
      if (type === 'string' || values.every(v => typeof v === 'string'))
        return literalUnion(values.map(String), 'string')
      if (type === 'number' || type === 'integer')
        return literalUnion(values.filter(v => typeof v === 'number'), 'number')
    }
    switch (type) {
      case 'string':
        return 'string'
      case 'number':
      case 'integer':
        return 'number'
      case 'boolean':
        return 'boolean'
      case 'array': {
        const item = this.type(schema.items, indent, ctx)
        return /^[A-Za-z0-9_.]+$/.test(item) ? `${item}[]` : `Array<${item}>`
      }
      case 'object':
      case undefined:
        if (schema.properties && Object.keys(schema.properties).length)
          return this.object(schema, indent, ctx)
        return type === 'object' ? 'Record<string, unknown>' : 'unknown'
      default:
        return 'unknown'
    }
  }

  object(schema, indent, ctx) {
    const inner = indent + '  '
    const lines = ['{']
    for (const name of Object.keys(schema.properties).sort()) {
      const prop = schema.properties[name] || {}
      const required = !ctx.allOptional && isRequired(schema, name, prop)
      const docs = [
        prop.description,
        prop.format ? `Format: \`${prop.format}\`` : null,
        prop['x-truto-deprecated'] || prop.deprecated ? '@deprecated' : null,
      ]
      let type = this.type(prop, inner, ctx)
      if (!required && type !== 'unknown') type = `${type} | null`
      lines.push(
        comment(docs, inner) +
          `${inner}${key(name)}${required ? '' : '?'}: ${type}`
      )
    }
    // Environments can add fields to a unified model, so other keys can come
    // back (and be sent). They are typed `unknown`.
    lines.push(`${inner}[key: string]: unknown`)
    lines.push(`${indent}}`)
    return lines.join('\n')
  }
}

export function generate(
  spec,
  { source = "Truto's OpenAPI spec (GET /schema/openapi.yml)" } = {}
) {
  const schemas = (spec.components && spec.components.schemas) || {}
  const paths = spec.paths || {}

  // A unified model resource is a path `/unified/<model>/<resource>` whose
  // response schema the spec names by `x-truto-api-resource`.
  const resources = new Map() // 'model/resource' -> { model, resource, methods }
  for (const [p, item] of Object.entries(paths)) {
    const m = /^\/unified\/([^/]+)\/([^/]+)/.exec(p)
    if (!m) continue
    const id = `${m[1]}/${m[2]}`
    const entry = resources.get(id) || {
      model: m[1],
      resource: m[2],
      methods: new Set(),
    }
    for (const op of Object.values(item || {})) {
      if (op && typeof op === 'object' && op['x-truto-method-name'])
        entry.methods.add(op['x-truto-method-name'])
    }
    resources.set(id, entry)
  }

  const byApiResource = new Map()
  for (const [name, schema] of Object.entries(schemas)) {
    const r = schema && schema['x-truto-api-resource']
    if (typeof r === 'string') byApiResource.set(r, name)
  }

  const known = new Set()
  const entries = []
  for (const [id, entry] of [...resources.entries()].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0
  )) {
    const name = byApiResource.get(id)
    if (!name) continue
    const bodies = {}
    for (const method of [...entry.methods].sort()) {
      if (NO_BODY_METHODS.has(method)) continue
      const bodyName = byApiResource.get(`${id}/${method}`)
      if (bodyName) bodies[method] = bodyName
    }
    known.add(name)
    Object.values(bodies).forEach(n => known.add(n))
    entries.push({ ...entry, name, bodies })
  }
  if (!entries.length) throw new Error('No unified model resources found in the spec')

  const gen = new Generator(schemas)
  const out = []
  out.push(
    '// Generated by scripts/generate-unified-types.mjs from ' + source + '.',
    '// Do not edit by hand: run `yarn generate:unified-types`.',
    '//',
    '// Types only; this file has no runtime code.',
    '/* eslint-disable */',
    ''
  )

  for (const e of entries) {
    const schema = schemas[e.name]
    out.push(
      comment(
        [
          schema.description || `A \`${e.model}\` \`${e.resource}\` record.`,
          '',
          `Returned by the unified API at \`/unified/${e.model}/${e.resource}\`.`,
          schema['x-truto-deprecated'] ? '@deprecated' : null,
        ].filter(x => x !== null),
        ''
      ) +
        `export interface ${e.name} ${gen.object(schema, '', { known })}\n`
    )
    for (const [method, bodyName] of Object.entries(e.bodies)) {
      const body = schemas[bodyName]
      out.push(
        comment(
          [
            `Request body for \`${method}\` on \`/unified/${e.model}/${e.resource}\`.`,
            'Which fields an integration needs varies, so every field is optional.',
          ],
          ''
        ) +
          `export interface ${bodyName} ${gen.object(body, '', {
            known,
            allOptional: true,
          })}\n`
      )
    }
  }

  // The lookup map: model -> resource -> types.
  const models = new Map()
  for (const e of entries) {
    if (!models.has(e.model)) models.set(e.model, [])
    models.get(e.model).push(e)
  }
  const map = ['/**', ' * Every unified model and resource in the spec, with its record type, the', ' * methods it has, and the request body type of each write method.', ' */', 'export interface UnifiedModels {']
  for (const [model, list] of models) {
    map.push(`  ${key(model)}: {`)
    for (const e of list) {
      const methods = [...e.methods].sort().map(m => JSON.stringify(m))
      const bodies = Object.entries(e.bodies)
        .map(([m, n]) => `${key(m)}: ${n}`)
        .join('; ')
      map.push(
        `    ${key(e.resource)}: {`,
        `      record: ${e.name}`,
        `      methods: ${methods.length ? methods.join(' | ') : 'never'}`,
        `      bodies: {${bodies ? ` ${bodies} ` : ''}}`,
        '    }'
      )
    }
    map.push('  }')
  }
  map.push('}', '')
  out.push(map.join('\n'))
  return out.join('\n')
}

async function main() {
  const source = process.argv[2] || DEFAULT_SOURCE
  const spec = await loadSpec(source)
  const code = generate(spec)
  await writeFile(OUT, code)
  await writeFile(INDEX, replaceExportBlock(await readFile(INDEX, 'utf8'), code))
  const count = (code.match(/^export interface /gm) || []).length
  console.log(`Wrote ${path.relative(process.cwd(), OUT)} (${count} interfaces)`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err)
    process.exit(1)
  })
}
