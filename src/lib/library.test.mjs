// Wissen (library) test suite. Plain node — run with:  npm run test:library
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  parseFrontMatter, toFrontMatterDoc, renderDoc, headingsOf, groupDocs, reorderWithin,
  searchDocs, docFilePath, buildLibrarySeed, LIBRARY_SEED,
} from './library.js'
import { planSeedImport, buildImportWrites, compareFields } from './seedImport.js'

let passed = 0
let failed = 0
function test(name, fn) {
  try {
    fn()
    passed++
    console.log(`  ✓ ${name}`)
  } catch (e) {
    failed++
    console.log(`  ✗ ${name}\n    ${e.stack.split('\n').slice(0, 4).join('\n    ')}`)
  }
}
const DIR = new URL('../../seed/ilema/bibliothek/', import.meta.url)
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.md')).map((name) => ({ name, text: fs.readFileSync(new URL(name, DIR), 'utf8') }))
const index = JSON.parse(fs.readFileSync(new URL('../../seed/ilema/bibliothek-index.json', import.meta.url)))
const SEED = buildLibrarySeed(files, index)

test('front matter: title, slug, category, source, source_version (quoted values)', () => {
  const { data, body } = parseFrontMatter(files.find((f) => f.name.startsWith('praemali-phase-1')).text)
  assert.equal(data.title, 'Praemali · Phase 1: Phonologie')
  assert.equal(data.slug, 'praemali-phase-1-phonologie')
  assert.equal(data.category, 'Sprache')
  assert.equal(data.source, 'ilema_phase1_phonology.pdf')
  assert.equal(data.source_version, 'v2.1')
  assert.match(body.trimStart(), /^# Praemali · Phase 1/)
  const round = parseFrontMatter(toFrontMatterDoc({ title: 'A "q"', slug: 'a', category: 'Welt', source: 's', source_version: 'v', body: 'x' }))
  assert.equal(round.data.title, 'A "q"')
})

test('the 10 documents in index order, grouped Sprache / Welt / Kultur', () => {
  assert.equal(SEED.docs.length, 10)
  assert.deepEqual(SEED.docs.map((d) => d.slug), index.map((e) => e.slug))
  const g = groupDocs(SEED.docs.map((d, i) => ({ ...d, id: d.slug, sort_order: i })))
  assert.deepEqual(g.map((x) => [x.category, x.docs.length]), [['Sprache', 6], ['Welt', 3], ['Kultur', 1]])
})

test('rendering: tables, blockquotes, nested lists, italics, IPA, heading anchors + TOC', () => {
  for (const d of SEED.docs) {
    const { html, toc } = renderDoc(d.body)
    assert.ok(toc.length > 0, d.slug)
    for (const h of toc) assert.ok(html.includes(`id="${h.id}"`), `${d.slug} #${h.id}`)
    assert.equal(new Set(toc.map((h) => h.id)).size, toc.length, `unique ids in ${d.slug}`)
  }
  const p1 = renderDoc(SEED.docs.find((d) => d.slug === 'praemali-phase-1-phonologie').body).html
  assert.ok((p1.match(/<table>/g) || []).length >= 5, 'Phase 1 tables')
  assert.match(p1, /<blockquote>/)
  assert.match(p1, /<em>/)
  assert.match(p1, /ʃ/)
  assert.match(p1, /<div class="doc-table-wrap"><table>/)
  const nested = renderDoc('- a\n  - b\n    - c\n').html
  assert.match(nested, /<ul>\s*<li>a\s*<ul>\s*<li>b\s*<ul>/)
  assert.doesNotMatch(renderDoc('<script>x</script>').html, /<script>/)
  assert.deepEqual(headingsOf('# A\n## A\n## A').map((h) => h.id), ['a', 'a-1', 'a-2'])
})

test('reorder within a category renumbers it', () => {
  const docs = [
    { id: 'a', category: 'Welt', sort_order: 0, title: 'A' },
    { id: 'b', category: 'Welt', sort_order: 1, title: 'B' },
    { id: 'c', category: 'Kultur', sort_order: 0, title: 'C' },
  ]
  assert.deepEqual(reorderWithin(docs, 'b', -1), [{ id: 'b', sort_order: 0 }, { id: 'a', sort_order: 1 }])
  assert.deepEqual(reorderWithin(docs, 'a', -1), [])
})

test('search: snippets with the heading to jump to', () => {
  const docs = SEED.docs.map((d) => ({ ...d, id: d.slug }))
  const r = searchDocs(docs, 'Tavvarlaa')
  assert.ok(r.length >= 1)
  assert.ok(r[0].snippets[0].match.toLowerCase() === 'tavvarlaa')
  assert.ok(r[0].snippets[0].anchor)
  assert.deepEqual(searchDocs(docs, ''), [])
})

test('export path per category', () => {
  assert.equal(docFilePath({ category: 'Sprache', slug: 'x' }), 'wissen/sprache/x.md')
})

test('import: 10 new; an edited doc + a changed seed doc → conflict with a body diff field', () => {
  const plan = planSeedImport(LIBRARY_SEED, SEED, [])
  assert.equal(plan.counts.neu, 10)
  const w = buildImportWrites(LIBRARY_SEED, plan)
  assert.deepEqual(w.creates.map((c) => c.sort_order), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  let rows = w.creates.map((c) => ({ id: c.slug, ...c }))
  assert.equal(planSeedImport(LIBRARY_SEED, SEED, rows).counts.unveraendert, 10)
  // reordering is not an edit
  rows = rows.map((r) => (r.slug === 'nachthimmel' ? { ...r, sort_order: 0 } : r))
  assert.equal(planSeedImport(LIBRARY_SEED, SEED, rows).counts.unveraendert, 10)
  rows = rows.map((r) => (r.slug === 'nachthimmel' ? { ...r, body: r.body + '\nMeine Ergänzung.\n' } : r))
  const files2 = files.map((f) => (f.name === 'nachthimmel.md' ? { ...f, text: f.text.replace('The Sky Above Ilema', 'The Sky Above Ilema (v2)') } : f))
  const SEED2 = buildLibrarySeed(files2, index)
  assert.notEqual(SEED2.version, SEED.version)
  const p2 = planSeedImport(LIBRARY_SEED, SEED2, rows)
  assert.equal(p2.counts.konflikt, 1)
  const c = p2.items.find((i) => i.status === 'konflikt')
  assert.deepEqual(compareFields(LIBRARY_SEED, c.row, c.mapped).filter((f) => f.differs).map((f) => f.field), ['body'])
})

console.log(`\n${failed === 0 ? 'PASS ✅' : 'FAIL ❌'} (${passed} passed, ${failed} failed)`)
process.exit(failed === 0 ? 0 : 1)
