#!/usr/bin/env node
// Writes the runtime files of the types-only `@truto/truto-ts-sdk/unified`
// entry, after `tsc -p tsconfig.unified.json` has written its declarations.
//
// The entry exports no values, but a bundler or Node can still be asked to
// load it: with `verbatimModuleSyntax`, `import { type X } from '.../unified'`
// compiles to `import {} from '.../unified'`. These empty modules let that
// resolve, for `import` and for `require`.
import { mkdir, writeFile, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'dist',
  'unified'
)

await access(path.join(DIR, 'unified.d.ts')).catch(() => {
  throw new Error('dist/unified/unified.d.ts is missing: run tsc -p tsconfig.unified.json first')
})
await mkdir(DIR, { recursive: true })
await writeFile(
  path.join(DIR, 'unified.js'),
  '// Types only: see unified.d.ts.\nexport {}\n'
)
await writeFile(
  path.join(DIR, 'unified.cjs'),
  "// Types only: see unified.d.ts.\n'use strict'\nObject.defineProperty(exports, '__esModule', { value: true })\n"
)
