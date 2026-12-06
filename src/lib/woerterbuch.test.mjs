// Praemali-Wörterbuch test suite. Plain node — run with:
//   npm run test:woerterbuch
// Search by form / root / meaning, template order + recognised templates,
// root normalisation and collisions, phrases, function-word groups, name links.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  normalizeRoot,
  rootKey,
  inferTemplate,
  groupForms,
  templateLabel,
  searchLexicon,
  searchLexiconBrief,
  rootCollisions,
  phraseParts,
  groupByDomain,
  functionCategoryLabel,
  resolveNameLinks,
  lexiconContent,
  matchesFilters,
} from './woerterbuch.js'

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
const ENTRIES = SEED.entries.map((e, i) => ({ id: `id${i}`, ...lexiconContent(e) }))
const byRoot = (r) => ENTRIES.find((e) => e.root === r && e.kind === 'root')

console.log('\n# Roots')

test('typed roots are normalised ("nkt", "n k t", "Sh-m-n")', () => {
  assert.equal(normalizeRoot('nkt'), 'N-K-T')
  assert.equal(normalizeRoot('n k t'), 'N-K-T')
  assert.equal(normalizeRoot('Sh-m-n'), 'SH-M-N')
  assert.equal(normalizeRoot('shmn'), 'SH-M-N')
  assert.equal(rootKey('N-K-T'), rootKey('nkt'))
})

test('adding a root that already exists is detected (any spelling)', () => {
  assert.equal(rootCollisions(ENTRIES, 'nkt').length, 1)
  assert.equal(rootCollisions(ENTRIES, 'N-K-T', byRoot('N-K-T').id).length, 0) // itself
  assert.equal(rootCollisions(ENTRIES, 'Q-Q-Q').length, 0)
})

console.log('\n# Forms')

test('forms are ordered by template with German labels', () => {
  const groups = groupForms(byRoot('N-K-T'))
  assert.deepEqual(groups.map((g) => g.label), [
    'Grundnomen', 'Täter', 'Abstraktum', 'Ort/Werkzeug', 'Adjektiv', 'Perfektiv', 'Imperfektiv', 'Kausativ', 'Intensiv', 'Plural',
  ])
  assert.deepEqual(groups[2].forms.map((f) => [f.form, f.register]), [['nukaat', 'sacred'], ['nukat', 'common']])
  assert.equal(templateLabel('Negated noun'), 'Negated noun')
  assert.equal(templateLabel('Place'), 'Ort/Werkzeug')
})

test('unnamed dictionary forms are placed by their recognised shape (flagged)', () => {
  assert.equal(inferTemplate('B-M-N', 'bamnun'), 'Agent')
  assert.equal(inferTemplate('B-M-N', 'tabaman'), 'Causative')
  assert.equal(inferTemplate('B-M-N', 'bimah'), null) // irregular → sonstige
  const g = groupForms(byRoot('B-M-N'))
  assert.equal(g[0].label, 'Grundnomen')
  assert.equal(g[0].forms[0].inferred, 'Simple noun')
  assert.equal(g[g.length - 1].label, 'sonstige')
  // every source-labelled form agrees with the recogniser
  let checked = 0
  for (const e of ENTRIES) for (const f of e.forms) {
    if (!f.template || e.kind !== 'root') continue
    const t = inferTemplate(e.root, f.form)
    if (t) {
      checked++
      assert.equal(t, f.template, `${e.root} ${f.form}`)
    }
  }
  assert.ok(checked > 300)
})

console.log('\n# Search')

test('by root: "nkt", "N-K-T" and "n k t" find N-K-T first', () => {
  for (const q of ['nkt', 'N-K-T', 'n k t']) {
    const r = searchLexicon(ENTRIES, q)
    assert.equal(r[0].entry.root, 'N-K-T', q)
    assert.equal(r[0].hits[0].type, 'root')
  }
})

test('by form: "naktun" finds N-K-T and shows that form with its meaning', () => {
  const r = searchLexicon(ENTRIES, 'naktun')
  assert.equal(r[0].entry.root, 'N-K-T')
  const h = r[0].hits.find((x) => x.type === 'form')
  assert.equal(h.form, 'naktun')
  assert.equal(h.meaning, 'one who illuminates / guide')
})

test('by English meaning: "fool" finds B-M-N via its forms', () => {
  const r = searchLexicon(ENTRIES, 'fool')
  const bmn = r.find((x) => x.entry.root === 'B-M-N')
  assert.ok(bmn)
  assert.ok(bmn.hits.some((h) => h.type === 'meaning' && h.form === 'bomn'))
})

test('an exact sense ranks first: "light" → nokt before phrases that merely mention it', () => {
  const r = searchLexicon(ENTRIES, 'light')
  assert.equal(r[0].entry.headword, 'nokt')
  assert.ok(r.findIndex((x) => x.entry.kind === 'phrase') > 0)
})

test('function words, terms and phrases are searched too; notes only on request', () => {
  assert.equal(searchLexicon(ENTRIES, 'although')[0].entry.headword, 'dul')
  assert.equal(searchLexicon(ENTRIES, 'blue')[0].entry.headword, 'shamni')
  assert.ok(searchLexicon(ENTRIES, 'stars shine').some((r) => r.entry.kind === 'phrase'))
  assert.equal(searchLexicon(ENTRIES, 'reduplication').length, 0)
  assert.ok(searchLexicon(ENTRIES, 'reduplication', { notes: true }).some((r) => r.entry.root === 'B-M-N'))
})

test('filters: kind, domain, source, register', () => {
  const sacred = ENTRIES.filter((e) => matchesFilters(e, { register: 'sacred' }))
  assert.ok(sacred.length > 20 && sacred.every((e) => e.forms.some((f) => f.register === 'sacred')))
  assert.equal(ENTRIES.filter((e) => matchesFilters(e, { kind: 'function' })).length, 64)
  assert.equal(ENTRIES.filter((e) => matchesFilters(e, { source: 'Phase 3 (Vokabular v1.0)' })).length, 39)
  const r = searchLexicon(ENTRIES, 'illumination', { filters: { register: 'common' } })
  assert.ok(r[0].hits.filter((h) => h.form).every((h) => h.register === 'common'))
})

test('global Suche summary names the matching form', () => {
  const r = searchLexiconBrief(ENTRIES, 'naktal')
  assert.equal(r[0].form, 'naktal')
  assert.equal(r[0].meaning, 'place of light / beacon')
})

console.log('\n# Lists')

test('phrases split into phrase / glossing / translation', () => {
  const p = phraseParts(ENTRIES.find((e) => e.headword === 'Vel nokt taan'))
  assert.equal(p.translation, 'Song of our light')
  assert.match(p.glossing, /^vel\(song-CONSTRUCT\)/)
})

test('function words group by category with German headings', () => {
  const g = groupByDomain(ENTRIES, 'function', functionCategoryLabel)
  assert.equal(g.reduce((n, x) => n + x.entries.length, 0), 64)
  assert.ok(g.some((x) => x.label === 'Zahlwörter' && x.entries.length === 13))
  assert.ok(g.some((x) => x.label === 'Präpositionen (Akkusativ)'))
})

test('name links resolve to characters (incl. aliases), places and regions; others stay plain', () => {
  const links = resolveNameLinks(['Nektus', 'Thalen', 'Norden', 'Unbekannt'], {
    characters: [{ id: 'c1', name: 'Der Lichte', card: { aliases: ['Nektus'] } }],
    places: [{ id: 'p1', name: 'Thalen' }],
    regions: [{ id: 'r1', name: 'Norden' }],
  })
  assert.deepEqual(links.map((l) => [l.name, l.kind, l.id]), [
    ['Nektus', 'character', 'c1'], ['Thalen', 'place', 'p1'], ['Norden', 'region', 'r1'], ['Unbekannt', null, null],
  ])
})

console.log(`\n${failed === 0 ? 'PASS ✅' : 'FAIL ❌'} (${passed} passed, ${failed} failed)`)
process.exit(failed === 0 ? 0 : 1)
