// What our own texts say about a repeat after a 429 or 425. A call that makes
// several requests to the app can get one after an earlier request wrote, so no
// text may say that such a call did nothing. The first test catches known
// wordings only: a new wording can pass it. The last test, which requires the
// README and the release note to state the limit, is the real protection.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const read = path =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

/** The sentences of a text, also when they run over comment lines. */
const sentences = text =>
  text
    .replace(/^\s*(\/\*\*?|\*\/|\*|\/\/)/gm, ' ')
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s/)

const TRY_LATER =
  /\b(429|425|refus\w*|turned away|turn\w* (\w+ ){1,3}away|rate.limit\w*|too many requests)\b/i
const DID_NOTHING =
  /before (it|the call|they|the app|anything|doing)\b.{0,20}\b(did|does|do|doing|done|happen\w*|start\w*|ran|runs|wrote|written)\b|\b(did|does|do|done|has done|wrote|writes|changed|changes|made|makes) nothing\b|\bnothing (was|is|has been|gets|got) (done|written|made|sent|changed|created)\b|\bno (record|write) (was|is|has been) (made|written|created)\b|\b(did|does|do|has|have|was|were|is) ?n[o']t (yet )?(run|ran|start|started|write|written|reach|reached|been sent|made|create|created)\b|\bnever (ran|runs|reached|reaches|wrote|writes|started)\b|\b(always|is|are) safe to (send|repeat|retry)\b/i

const claims = text =>
  sentences(text).filter(
    sentence => TRY_LATER.test(sentence) && DID_NOTHING.test(sentence)
  )

const changelog = read('CHANGELOG.md').split(/^## /m)
const release = changelog.find(part => part.startsWith('2.6.0'))
const TEXTS = [
  ['README.md', read('README.md')],
  ['the 2.6.0 release note', release],
  ['examples/retry.ts', read('examples/retry.ts')],
  ...readdirSync(new URL('../src', import.meta.url), { recursive: true })
    .filter(path => path.endsWith('.ts') && !path.startsWith('generated'))
    .map(path => [`src/${path}`, read(`src/${path}`)]),
]

test('no text says that a 429 or 425 did nothing', () => {
  assert.ok(TEXTS.length > 20, 'the files of src are read')
  for (const [name, text] of TEXTS) assert.deepEqual(claims(text), [], name)
})

test('the check above finds such a claim in other words', () => {
  for (const text of [
    // What the first version of this release said.
    'After a 429 they are repeated, because those refuse the call before it does anything.',
    '/** Refused before the call did anything: safe to send again. */',
    ' * can make it twice. So a write goes out again only when the answer says it\n * was refused before it did anything (429, 425).',
    // Other ways to say it.
    'After a 429 nothing was written, so the create is sent again.',
    'A rate limited call never reached the app.',
    'A write that gets a 425 has not started yet.',
    '// Too many requests: the call\n// did nothing, repeat it.',
    'A `429` is always safe to repeat.',
    'The app turned the create away and no record was made.',
  ]) {
    assert.equal(claims(text).length, 1, text)
  }
})

test('the README and the release note name the limit and the way to avoid it', () => {
  for (const text of [read('README.md'), release]) {
    const at = text.search(/makes? several requests to the app/)
    assert.ok(at > 0)
    const part = text.slice(text.lastIndexOf('\n', at), text.indexOf('\n', at))
    for (const words of [
      '429 or 425',
      'after an earlier one already wrote',
      'does not say so yet',
      '`noRetry: true`',
      "`truto_write_result: 'unclear'`",
    ]) {
      assert.ok(part.includes(words), words)
    }
  }
})
