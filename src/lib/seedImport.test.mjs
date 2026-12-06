// Seed-import test suite. Plain node — run with:
//   npm run test:seedimport
// Covers hashing, the preview (neu / geändert / unverändert / Konflikt /
// nicht mehr in der Quelle), the re-import rules a–d and the conflict choices
// (keep mine / take new / skip), using the real Praemali seed.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  canonicalJson,
  hashValue,
  planSeedImport,
  buildImportWrites,
  compareFields,
  isEditedSinceImport,
  planHasWork,
} from './seedImport.js'
import { LEXICON_SEED } from './woerterbuch.js'

let passed = 0
let failed = 0
function test(name, fn) {
  try {
    fn()
    passed++
    console.log(`  ✓ ${name}`)
  } catch (e) {
    failed++
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 3).join('\n    ')}`)
  }
}

const SEED = JSON.parse(fs.readFileSync(new URL('../../seed/ilema/ilema-lexikon.json', import.meta.url)))
const clone = (x) => JSON.parse(JSON.stringify(x))

// A tiny in-memory "table": apply writes like the repository would.
let idSeq = 0
function apply(rows, writes) {
  let out = rows.map((r) => ({ ...r }))
  for (const c of writes.creates) out.push({ id: `row-${++idSeq}`, project_id: 'p', ...c })
  for (const u of writes.updates) out = out.map((r) => (r.id === u.id ? { ...r, ...u.patch } : r))
  out = out.filter((r) => !writes.deletes.includes(r.id))
  return out
}
// What Postgres hands back: '' may come back as null, key order differs.
const throughPostgres = (row) => {
  const o = {}
  for (const k of Object.keys(row).reverse()) o[k] = row[k] === '' ? null : row[k]
  return o
}

console.log('\n# Hashing')

test('canonical JSON ignores key order; the hash follows content', () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] }), canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }))
  assert.equal(hashValue({ a: 1, b: 2 }), hashValue({ b: 2, a: 1 }))
  assert.notEqual(hashValue({ a: 1 }), hashValue({ a: 2 }))
  assert.match(hashValue({ a: 1 }), /^[0-9a-f]{14}$/)
})

console.log('\n# First import')

let table = []
test('the preview of an empty project lists every record as neu, nothing is written yet', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED, table)
  assert.equal(plan.items.length, 224)
  assert.deepEqual(plan.counts, { neu: 224, geaendert: 0, unveraendert: 0, konflikt: 0, nicht_mehr: 0 })
  assert.equal(table.length, 0) // planning never writes
  assert.equal(plan.version, '1')
})

test('confirming creates 224 rows with provenance; the counts match the README', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED, table)
  const w = buildImportWrites(LEXICON_SEED, plan, {}, '2026-12-06T10:00:00Z')
  assert.equal(w.creates.length, 224)
  assert.equal(w.counts.neu, 224)
  table = apply(table, w)
  const kinds = {}
  for (const r of table) kinds[r.kind] = (kinds[r.kind] || 0) + 1
  assert.deepEqual(kinds, { root: 138, compound: 2, term: 14, function: 64, phrase: 6 })
  assert.equal(table.reduce((n, r) => n + r.forms.length, 0), 886)
  const nkt = table.find((r) => r.seed_key === 'n-k-t')
  assert.equal(nkt.seed_file, 'ilema-lexikon.json')
  assert.equal(nkt.seed_version, '1')
  assert.equal(nkt.seed_hash, hashValue(SEED.entries.find((e) => e.id === 'n-k-t')))
  assert.equal(nkt.import_hash, hashValue(LEXICON_SEED.content(nkt)))
  assert.equal(nkt.root, 'N-K-T')
  assert.equal(table.find((r) => r.seed_key === 'fn:ak').root, '') // no root → ''
})

console.log('\n# Re-import rules')

test('a) the same seed again → all unverändert, no writes', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED, table.map(throughPostgres))
  assert.equal(plan.counts.unveraendert, 224)
  assert.equal(planHasWork(plan), false)
  const w = buildImportWrites(LEXICON_SEED, plan)
  assert.equal(w.creates.length + w.updates.length + w.deletes.length, 0)
})

test('rows that went through Postgres (null for "", other key order) do not read as edited', () => {
  for (const r of table) assert.equal(isEditedSinceImport(LEXICON_SEED, throughPostgres(r)), false, r.seed_key)
})

// Seed v2: change n-k-t (I edit it too → conflict), change v-r-s (untouched →
// update), drop fn:ves, add a new root.
const SEED2 = clone(SEED)
SEED2.version = 2
SEED2.entries.find((e) => e.id === 'n-k-t').gloss = 'light, radiance'
SEED2.entries.find((e) => e.id === 'v-r-s').forms.push({ form: 'varasun', meaning: 'seer' })
SEED2.entries = SEED2.entries.filter((e) => e.id !== 'fn:ves')
SEED2.entries.push({ id: 'z-r-k', kind: 'root', root: 'Z-R-K', headword: 'zork', gloss: 'test', domain: 'X', source: 'Test', forms: [], notes: '', name_links: [] })

test('an edit in the app makes the row read as edited', () => {
  table = table.map((r) => (r.seed_key === 'n-k-t' ? { ...r, notes: r.notes + '\n\nMeine Notiz.' } : r))
  assert.equal(isEditedSinceImport(LEXICON_SEED, table.find((r) => r.seed_key === 'n-k-t')), true)
})

test('b, c, d) seed v2 → geändert, Konflikt, neu, nicht mehr in der Quelle', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED2, table)
  assert.deepEqual(plan.counts, { neu: 1, geaendert: 1, unveraendert: 221, konflikt: 1, nicht_mehr: 1 })
  assert.equal(plan.items.find((i) => i.status === 'geaendert').key, 'v-r-s')
  assert.equal(plan.items.find((i) => i.status === 'konflikt').key, 'n-k-t')
  assert.equal(plan.items.find((i) => i.status === 'neu').key, 'z-r-k')
  assert.equal(plan.missing[0].key, 'fn:ves')
  assert.equal(plan.version, '2')
})

test('the conflict view compares field by field', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED2, table)
  const c = plan.items.find((i) => i.status === 'konflikt')
  const diff = compareFields(LEXICON_SEED, c.row, c.mapped).filter((f) => f.differs)
  assert.deepEqual(diff.map((f) => f.field), ['gloss', 'notes'])
  assert.equal(diff[0].mine, 'light, illumination, guidance')
  assert.equal(diff[0].seed, 'light, radiance')
})

test('undecided: the conflict is skipped, the missing row is KEPT (never auto-deleted)', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED2, table)
  const w = buildImportWrites(LEXICON_SEED, plan, {})
  assert.equal(w.deletes.length, 0)
  assert.equal(w.counts.konflikt_uebersprungen, 1)
  assert.equal(w.counts.nicht_mehr_in_quelle, 1)
  assert.equal(w.updates.length, 1) // only v-r-s
  assert.equal(w.creates.length, 1) // z-r-k
  const after = apply(table, w)
  assert.ok(after.find((r) => r.seed_key === 'fn:ves'))
  assert.match(after.find((r) => r.seed_key === 'n-k-t').notes, /Meine Notiz/)
  // skipped → asks again next time
  assert.equal(planSeedImport(LEXICON_SEED, SEED2, after).counts.konflikt, 1)
})

test('keep mine: content stays, next import of the same seed skips it, a later change asks again', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED2, table)
  const w = buildImportWrites(LEXICON_SEED, plan, { conflicts: { 'n-k-t': 'mine' } })
  assert.equal(w.counts.konflikt_meine, 1)
  const after = apply(table, w)
  const nkt = after.find((r) => r.seed_key === 'n-k-t')
  assert.equal(nkt.gloss, 'light, illumination, guidance')
  assert.match(nkt.notes, /Meine Notiz/)
  assert.equal(isEditedSinceImport(LEXICON_SEED, nkt), true) // still "in der App geändert"
  assert.equal(planSeedImport(LEXICON_SEED, SEED2, after).counts.konflikt, 0) // rule a
  const SEED3 = clone(SEED2)
  SEED3.entries.find((e) => e.id === 'n-k-t').gloss = 'light (v3)'
  assert.equal(planSeedImport(LEXICON_SEED, SEED3, after).items.find((i) => i.key === 'n-k-t').status, 'konflikt')
})

test('take new: the seed version replaces mine and the row is clean again', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED2, table)
  const after = apply(table, buildImportWrites(LEXICON_SEED, plan, { conflicts: { 'n-k-t': 'new' } }))
  const nkt = after.find((r) => r.seed_key === 'n-k-t')
  assert.equal(nkt.gloss, 'light, radiance')
  assert.doesNotMatch(nkt.notes, /Meine Notiz/)
  assert.equal(isEditedSinceImport(LEXICON_SEED, nkt), false)
  assert.equal(nkt.seed_version, '2')
})

test('missing rows are deleted only when you say so', () => {
  const plan = planSeedImport(LEXICON_SEED, SEED2, table)
  const ves = plan.missing[0].row
  const w = buildImportWrites(LEXICON_SEED, plan, { missing: { [ves.id]: 'delete' } })
  assert.deepEqual(w.deletes, [ves.id])
  assert.equal(w.counts.geloescht, 1)
})

test('a hand-made root with the same consonants is a conflict, not a duplicate', () => {
  const mine = [{ id: 'mine', kind: 'root', root: 'n-k-t', headword: 'nokt', gloss: 'my light', forms: [], name_links: [] }]
  const plan = planSeedImport(LEXICON_SEED, SEED, mine)
  const c = plan.items.find((i) => i.key === 'n-k-t')
  assert.equal(c.status, 'konflikt')
  assert.equal(c.unlinked, true)
  assert.equal(plan.counts.neu, 223)
  const after = apply(mine, buildImportWrites(LEXICON_SEED, plan, { conflicts: { 'n-k-t': 'mine' } }))
  const row = after.find((r) => r.id === 'mine')
  assert.equal(row.gloss, 'my light')
  assert.equal(row.seed_key, 'n-k-t') // now linked
  assert.equal(isEditedSinceImport(LEXICON_SEED, row), true)
  assert.equal(after.filter((r) => r.kind === 'root' && r.root.toUpperCase() === 'N-K-T').length, 1)
})

console.log(`\n${failed === 0 ? 'PASS ✅' : 'FAIL ❌'} (${passed} passed, ${failed} failed)`)
process.exit(failed === 0 ? 0 : 1)
