// Seed-merge test suite (Orte & Pantheon into existing data). Plain node:
//   npm run test:seedmerge
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { findBlock, upsertBlock, applyMergeOps, planField, makeBlock } from './seedMerge.js'
import { planIlemaMerge, buildIlemaWrites, writeCount, ORTE_FILE, PANTHEON_FILE, ORTSREGISTER_BLOCK, PANTHEON_BLOCK } from './ilemaMerge.js'
import { makeResolver, extractHashRefs } from './hashlinks.js'
import { hashValue } from './seedImport.js'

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
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../../seed/ilema/${f}`, import.meta.url)))
const ORTE = read('ilema-orte.json')
const PANTHEON = read('ilema-pantheon.json')
const clone = (x) => JSON.parse(JSON.stringify(x))

// An existing project: my own words everywhere, painted regions, a split
// Valkorin/Bambam, Mortius as antagonist, a Prolog shifting the numbering.
const B1 = 'book-1'
function existing() {
  return {
    books: [{ id: B1, title: 'Buch 1' }, { id: 'book-2', title: 'Buch 2' }],
    regions: [
      { id: 'r-agr', name: 'Agrinal', colour: '#0f0', description: '' },
      { id: 'r-adn', name: 'adneroth', colour: '#00f', description: 'Mein Norden.' },
    ],
    places: [
      { id: 'p-sp', name: 'Porsiran', name_final: true, place_type: '', region_id: null, language_name: '', coords: { col: 3, row: 4 },
        card: { description: 'Meine Hauptstadt.', aliases: ['Die Brückenstadt'], notes: 'Meine Notiz oben.' } },
      { id: 'p-nm', name: 'Norta Markal', name_final: true, place_type: 'Festung', region_id: null, language_name: '', coords: null, card: {} },
    ],
    characters: [
      { id: 'c-val', name: 'Valkorin', role: 'deity', language_name: '', card: { titles: ['Der Gleichgewichtige'] } },
      { id: 'c-bam', name: 'Bambam', role: 'companion', language_name: '', card: {} },
      { id: 'c-mor', name: 'Mortius', role: 'antagonist', language_name: 'mein Mortius', card: { sex: 'männlich', notes: 'Meine Mortius-Notizen.', titles: ['Der Gefallene'] } },
      { id: 'c-amr', name: 'Amrex', role: 'protagonist', card: {} },
    ],
    relationships: [
      { id: 'rel-1', from_character_id: 'c-mor', to_character_id: 'c-amr', type: 'feind', note: 'meins' },
    ],
    chapters: [
      { id: 'ch-0', book: B1, number: 1, title: 'Prolog' },
      { id: 'ch-1', book: B1, number: 2, title: 'Sturmflut' },
      { id: 'ch-2', book: B1, number: 3, title: 'Sternkarten', praemali_title: 'Mein Titel' },
      { id: 'ch-3', book: B1, number: 4, title: 'Gesetzeshüter' },
      { id: 'ch-4', book: B1, number: 5, title: 'Spaßvogel' },
      { id: 'ch-5', book: B1, number: 6, title: 'Kampfbereit' },
      { id: 'ch-x', book: 'book-2', number: 1, title: 'Kampfnarben' }, // Book 2 → must NOT match
    ],
  }
}
let seq = 0
const ids = new Map()
const newId = (s, k) => {
  const key = `${s}:${k}`
  if (!ids.has(key)) ids.set(key, `new-${++seq}`)
  return ids.get(key)
}
// Apply writes to the in-memory data like the repositories do.
function apply(data, w) {
  const out = clone(data)
  const map = { regions: 'regions', places: 'places', characters: 'characters', relationships: 'relationships', chapters: 'chapters' }
  for (const [t, key] of Object.entries(map)) {
    for (const c of w[t].creates) out[key].push(clone(c))
    for (const u of w[t].updates) out[key] = out[key].map((r) => (r.id === u.id ? applyMergeOps(r, u.ops, u.meta) : r))
  }
  return out
}

console.log('\n# Notes blocks')
const BLK = makeBlock('Aus dem Ortsregister:', 'Ortsregister')
test('a block is appended once, replaced in place, and my text around it stays', () => {
  let t = upsertBlock('Meine Notiz oben.', BLK, 'eins')
  assert.equal(t, 'Meine Notiz oben.\n\n[Aus dem Ortsregister:]\neins\n[Ende Ortsregister]')
  t += '\n\nMeine Notiz unten.'
  t = upsertBlock(t, BLK, 'zwei')
  assert.equal(t, 'Meine Notiz oben.\n\n[Aus dem Ortsregister:]\nzwei\n[Ende Ortsregister]\n\nMeine Notiz unten.')
  assert.equal(t.split('[Aus dem Ortsregister:]').length, 2) // never duplicated
  assert.equal(findBlock(t, BLK).inner, 'zwei')
})

test('field rules: empty → fill, mine → keep, imported+unchanged → update, imported+edited+seed changed → conflict', () => {
  const spec = (v) => ({ path: 'card.x', mode: 'fill', value: v })
  const wrote = (v) => ({ fields: { 'card.x': hashValue(v) } })
  assert.equal(planField({ card: { x: '' } }, spec('a'), null).action, 'fill')
  assert.equal(planField({ card: { x: 'mine' } }, spec('a'), null).action, 'keep')
  assert.equal(planField({ card: { x: 'a' } }, spec('a'), wrote('a')).action, 'unchanged')
  assert.equal(planField({ card: { x: 'a' } }, spec('b'), wrote('a')).action, 'update')
  assert.equal(planField({ card: { x: 'edited' } }, spec('b'), wrote('a')).action, 'conflict')
  assert.equal(planField({ card: { x: 'edited' } }, spec('a'), wrote('a')).action, 'keep') // seed same → mine stays, no question
  assert.equal(planField({ card: { x: '' } }, spec('a'), wrote('a')).action, 'keep') // I emptied it → stays empty
})

console.log('\n# First merge into existing data')
const data0 = existing()
let plan = planIlemaMerge({ orte: ORTE, pantheon: PANTHEON, data: data0, newId })
const S = plan.sections

test('Regionen: 2 painted ones filled/kept, 3 created', () => {
  assert.deepEqual(S.regions.counts, { neu: 3, ergaenzt: 1, unveraendert: 1, konflikt: 0 })
  const adn = S.regions.items.find((i) => i.key === 'Adneroth')
  assert.equal(adn.row.id, 'r-adn') // case-insensitive name match
  assert.equal(adn.fields[0].action, 'keep') // my description stays
})

test('Orte: Porsiran matched via the seed alias, everything else new, Norta Markal filled', () => {
  assert.equal(S.places.items.length, 51)
  assert.deepEqual(S.places.counts, { neu: 49, ergaenzt: 2, unveraendert: 0, konflikt: 0 })
  const sp = S.places.items.find((i) => i.key === 'Santal Porsiran')
  assert.equal(sp.row.id, 'p-sp')
  const f = Object.fromEntries(sp.fields.map((x) => [x.path, x]))
  assert.equal(f['card.description'].action, 'keep')
  assert.equal(f.place_type.action, 'fill')
  assert.deepEqual(f['card.aliases'].adds, ['Santal Porsiran']) // the seed name joins; 'Porsiran' is the card's own name
  assert.equal(f['card.notes'].action, 'fill')
  assert.equal(f.region_id.action, 'none') // the capital has no region
  const nm = S.places.items.find((i) => i.key === 'Norta Markal')
  assert.equal(Object.fromEntries(nm.fields.map((x) => [x.path, x])).place_type.action, 'keep')
})

test('Gottheiten: Valkorin is a Konflikt (Valkorin + Bambam), Mortius merged without overwriting', () => {
  assert.deepEqual(S.gods.counts, { neu: 16, ergaenzt: 1, unveraendert: 0, konflikt: 1 })
  const v = S.gods.items.find((i) => i.key === 'Valkorin')
  assert.equal(v.kind, 'match')
  assert.deepEqual(v.candidates.map((c) => c.id).sort(), ['c-bam', 'c-val'])
  const m = Object.fromEntries(S.gods.items.find((i) => i.key === 'Mortius').fields.map((x) => [x.path, x]))
  assert.equal(m.role.action, 'keep') // stays antagonist
  assert.equal(m['card.sex'].action, 'unchanged')
  assert.equal(m.language_name.action, 'keep')
  assert.equal(m['card.notes'].action, 'fill') // block added below my notes
  assert.ok(!S.gods.items.some((i) => i.fields.some((f) => /titles|book_status/.test(f.path))))
})

test('Beziehungen: Valkorin undecided does not block; 8 relationships planned', () => {
  assert.deepEqual(S.relationships.counts.neu, 8)
  const parent = S.relationships.items.find((i) => i.type === 'elternteil')
  assert.match(parent.rec.note, /nicht benannten/)
})

test('Kapiteltitel: matched by German title in Book 1 despite the Prolog; Kampfnarben unassigned', () => {
  const T = Object.fromEntries(S.chapterTitles.items.map((i) => [i.rec.title_de, i]))
  assert.equal(T.Sturmflut.row.id, 'ch-1') // number 2 in my book, number 1 in the seed
  assert.equal(T.Sternkarten.fields[0].action, 'keep') // my own Praemali title
  assert.equal(T.Sternkarten.fields[1].action, 'fill') // etymology was empty
  assert.equal(T.Kampfnarben.status, 'offen') // only in Book 2 → not matched
  assert.deepEqual(S.chapterTitles.counts, { neu: 0, ergaenzt: 5, unveraendert: 0, konflikt: 0, offen: 1 })
})

let data1
test('writes: nothing I wrote is overwritten; blocks, aliases, roles as specified', () => {
  const w = buildIlemaWrites(plan, { orte: ORTE, pantheon: PANTHEON, now: 't1' })
  data1 = apply(data0, w)
  const sp = data1.places.find((p) => p.id === 'p-sp')
  assert.equal(sp.card.description, 'Meine Hauptstadt.')
  assert.deepEqual(sp.card.aliases, ['Die Brückenstadt', 'Santal Porsiran'])
  assert.match(sp.card.notes, /^Meine Notiz oben\.\n\n\[Aus dem Ortsregister:\]\n.+\n\[Ende Ortsregister\]$/)
  assert.deepEqual(sp.coords, { col: 3, row: 4 })
  assert.equal(sp.place_type, 'Hauptstadt (Insel)')
  assert.equal(sp.card.seed_meta[ORTE_FILE].key, 'Santal Porsiran')
  const mor = data1.characters.find((c) => c.id === 'c-mor')
  assert.equal(mor.role, 'antagonist')
  assert.equal(mor.language_name, 'mein Mortius')
  assert.deepEqual(mor.card.titles, ['Der Gefallene'])
  assert.match(mor.card.notes, /^Meine Mortius-Notizen\.\n\n\[Aus dem Pantheon-Dokument:\]\nGruppe: Santulan\nDomäne: Evil, corruption, darkness\nSuffix: -ius\nPaarpartner: Nektus\n/)
  assert.equal(data1.regions.find((r) => r.id === 'r-adn').description, 'Mein Norden.')
  assert.equal(data1.regions.find((r) => r.id === 'r-agr').description, '"The western land" — West\nAg- + G-R-N (west/fertility) + -al (land). Closest to standard Common Speech; Praemali is ceremonial only here.')
  assert.equal(data1.chapters.find((c) => c.id === 'ch-2').praemali_title, 'Mein Titel')
  assert.equal(data1.chapters.find((c) => c.id === 'ch-1').praemali_title, 'Walnasotr')
  assert.equal(data1.relationships.find((r) => r.id === 'rel-1').note, 'meins')
  assert.equal(data1.characters.find((c) => c.id === 'c-val').card.notes, undefined) // conflict → skipped
})

test('new records: places unplaced with region ids, gods as Gottheit without titles/book status', () => {
  const tur = data1.places.find((p) => p.name === 'Turamgard')
  assert.equal(tur.coords, null)
  assert.equal(tur.region_id, 'r-adn') // existing region "adneroth"
  const wondi = data1.places.find((p) => p.name === 'Wondimuun')
  assert.equal(wondi.region_id, data1.regions.find((r) => r.name === 'Wanilomnir').id) // region created by this import
  assert.equal(data1.places.find((p) => p.name === 'Satrilam').card.aliases[0], 'Satri Lamral')
  assert.equal(data1.places.filter((p) => p.coords == null).length, 50)
  const sh = data1.characters.find((c) => c.name === 'Shamuun')
  assert.equal(sh.role, 'deity')
  assert.equal(sh.card.sex, 'neutral')
  assert.equal(sh.language_name, 'SH-M-N (sky/nature)')
  assert.equal(data1.characters.find((c) => c.name === 'Varlea').language_name, 'V-R-L (life) — "The divine one of life"')
  assert.equal(sh.card.titles, undefined)
  assert.equal(sh.card.book_status, undefined)
  const rel = data1.relationships.find((r) => r.type === 'elternteil')
  assert.equal(data1.characters.find((c) => c.id === rel.from_character_id).name, 'Nektus')
  assert.equal(rel.to_character_id, sh.id)
  assert.equal(data1.relationships.length, 9)
})

test('#-links: new names and aliases resolve at once', () => {
  const resolver = makeResolver(data1.characters, data1.places, data1.regions)
  const refs = extractHashRefs('#Turamgard, #Satri Lamral, #Santal Porsiran, #Porsiran, #Shamuun, #Rumatia', resolver)
  assert.ok(refs.every((r) => r.resolved), JSON.stringify(refs.map((r) => [r.name, r.resolved])))
})

console.log('\n# Re-import')
test('same seeds again → nothing to write (rule a), nothing duplicated', () => {
  const p2 = planIlemaMerge({ orte: ORTE, pantheon: PANTHEON, data: data1, newId })
  const w2 = buildIlemaWrites(p2, { orte: ORTE, pantheon: PANTHEON })
  assert.equal(p2.sections.places.counts.unveraendert, 51)
  assert.equal(p2.sections.regions.counts.unveraendert, 5)
  assert.equal(p2.sections.relationships.counts.unveraendert, 8)
  assert.equal(p2.sections.gods.counts.konflikt, 1) // Valkorin still waits for me
  assert.equal(writeCount(w2), 0)
})

test('Konflikt resolved: Valkorin → my Valkorin card; Bambam alias merged; title untouched', () => {
  const decisions = { targets: { 'gods:Valkorin': 'c-val' } }
  const p = planIlemaMerge({ orte: ORTE, pantheon: PANTHEON, data: data1, decisions, newId })
  const d = apply(data1, buildIlemaWrites(p, { decisions, orte: ORTE, pantheon: PANTHEON }))
  const v = d.characters.find((c) => c.id === 'c-val')
  assert.deepEqual(v.card.aliases, ['Bambam'])
  assert.deepEqual(v.card.titles, ['Der Gleichgewichtige'])
  assert.match(v.card.notes, /Santulan/)
  assert.equal(d.characters.find((c) => c.id === 'c-bam').card.notes, undefined)
})

test('seed changes: imported values update, my edits are a Konflikt, my notes outside the block stay', () => {
  // I edit inside one imported block and below another
  const d = clone(data1)
  const tur = d.places.find((p) => p.name === 'Turamgard')
  tur.card.notes = tur.card.notes + '\n\nMeine Ergänzung.'
  const lam = d.places.find((p) => p.name === 'Lamrisal')
  lam.card.notes = lam.card.notes.replace('[Ende Ortsregister]', 'mein Zusatz im Block\n[Ende Ortsregister]')
  const O2 = clone(ORTE)
  O2.version = 2
  for (const n of ['Turamgard', 'Lamrisal']) O2.places.find((p) => p.name === n).etymology_notes += ' (v2)'
  O2.places.find((p) => p.name === 'Muurn').place_type = 'Dorf (v2)'
  const p = planIlemaMerge({ orte: O2, pantheon: PANTHEON, data: d, newId })
  const it = (k) => p.sections.places.items.find((i) => i.key === k)
  assert.equal(it('Turamgard').status, 'ergaenzt') // block untouched by me → updated
  assert.equal(it('Lamrisal').status, 'konflikt') // I edited inside the block
  assert.equal(it('Muurn').status, 'ergaenzt') // imported place_type → updated
  const w = buildIlemaWrites(p, { orte: O2, pantheon: PANTHEON })
  const d2 = apply(d, w)
  const t2 = d2.places.find((p) => p.name === 'Turamgard').card.notes
  assert.match(t2, /\(v2\)\n\[Ende Ortsregister\]\n\nMeine Ergänzung\.$/)
  assert.equal(t2.split('[Aus dem Ortsregister:]').length, 2)
  assert.match(d2.places.find((p) => p.name === 'Lamrisal').card.notes, /mein Zusatz im Block/) // default: keep mine
  assert.equal(d2.places.find((p) => p.name === 'Muurn').place_type, 'Dorf (v2)')
  // "Neue übernehmen" replaces the block content only
  const decisions = { fields: { 'places:Lamrisal|card.notes': 'new' } }
  const d3 = apply(d, buildIlemaWrites(planIlemaMerge({ orte: O2, pantheon: PANTHEON, data: d, decisions, newId }), { decisions, orte: O2, pantheon: PANTHEON }))
  assert.doesNotMatch(d3.places.find((p) => p.name === 'Lamrisal').card.notes, /mein Zusatz/)
})

test('a value I typed into an imported field is never replaced; my own field stays mine', () => {
  const d = clone(data1)
  d.places.find((p) => p.name === 'Muurn').place_type = 'Weiler'
  const O2 = clone(ORTE)
  O2.places.find((p) => p.name === 'Muurn').place_type = 'Dorf (v2)'
  const p = planIlemaMerge({ orte: O2, pantheon: PANTHEON, data: d, newId })
  const f = p.sections.places.items.find((i) => i.key === 'Muurn').fields.find((x) => x.path === 'place_type')
  assert.equal(f.action, 'conflict')
  const d2 = apply(d, buildIlemaWrites(p, { orte: O2, pantheon: PANTHEON }))
  assert.equal(d2.places.find((p) => p.name === 'Muurn').place_type, 'Weiler')
})

test('aliases are only ever added; an imported alias I removed is not re-added', () => {
  const d = clone(data1)
  d.places.find((p) => p.name === 'Satrilam').card.aliases = ['Mein Name']
  const O2 = clone(ORTE)
  O2.places.find((p) => p.name === 'Satrilam').aliases.push('Satri Neu')
  const d2 = apply(d, buildIlemaWrites(planIlemaMerge({ orte: O2, pantheon: PANTHEON, data: d, newId }), { orte: O2, pantheon: PANTHEON }))
  assert.deepEqual(d2.places.find((p) => p.name === 'Satrilam').card.aliases, ['Mein Name', 'Satri Neu'])
})

test('unassigned chapter title can be assigned by hand; renamed chapters stay matched by provenance', () => {
  const decisions = { assign: { '1:Kampfnarben': 'ch-x' } }
  const p = planIlemaMerge({ orte: ORTE, pantheon: PANTHEON, data: data1, decisions, newId })
  const d = apply(data1, buildIlemaWrites(p, { decisions, orte: ORTE, pantheon: PANTHEON }))
  assert.equal(d.chapters.find((c) => c.id === 'ch-x').praemali_title, 'Kisaritorn')
  d.chapters.find((c) => c.id === 'ch-1').title = 'Die Sturmflut'
  const p2 = planIlemaMerge({ orte: ORTE, pantheon: PANTHEON, data: d, newId })
  assert.equal(p2.sections.chapterTitles.items.find((i) => i.rec.title_de === 'Sturmflut').row.id, 'ch-1')
  assert.equal(p2.sections.chapterTitles.counts.offen, 0)
})

test('a chapter that already holds another register title cannot take a second one', () => {
  const decisions = { assign: { '1:Kampfnarben': 'ch-5' } } // Kampfbereit already has Tornistom
  const p = planIlemaMerge({ orte: ORTE, pantheon: PANTHEON, data: data1, decisions, newId })
  assert.equal(p.sections.chapterTitles.items.find((i) => i.key === '1:Kampfnarben').status, 'offen')
  const d = apply(data1, buildIlemaWrites(p, { decisions, orte: ORTE, pantheon: PANTHEON }))
  const kb = d.chapters.find((c) => c.id === 'ch-5')
  assert.equal(kb.praemali_title, 'Tornistom')
  assert.equal(kb.seed_meta[ORTE_FILE].key, '1:Kampfbereit')
})

test('a card already fed by another seed record is a Konflikt, not a silent second merge', () => {
  const d = clone(data1)
  const tur = d.places.find((x) => x.name === 'Turamgard')
  tur.card.aliases = ['Muurn'] // now also matches the seed's "Muurn"…
  d.places = d.places.filter((x) => x.name !== 'Muurn') // …whose own card is gone
  const p = planIlemaMerge({ orte: ORTE, pantheon: PANTHEON, data: d, newId })
  const it = p.sections.places.items.find((i) => i.key === 'Muurn')
  assert.equal(it.status, 'konflikt')
  assert.equal(it.owned, true)
})

test('write-time guard: a field I filled after the preview is not overwritten', () => {
  const p = planIlemaMerge({ orte: ORTE, pantheon: PANTHEON, data: existing(), newId })
  const w = buildIlemaWrites(p, { orte: ORTE, pantheon: PANTHEON })
  const d = existing()
  d.places.find((x) => x.id === 'p-sp').place_type = 'Inzwischen getippt'
  const after = apply(d, w)
  assert.equal(after.places.find((x) => x.id === 'p-sp').place_type, 'Inzwischen getippt')
})

void PANTHEON_FILE
void ORTSREGISTER_BLOCK
void PANTHEON_BLOCK
console.log(`\n${failed === 0 ? 'PASS ✅' : 'FAIL ❌'} (${passed} passed, ${failed} failed)`)
process.exit(failed === 0 ? 0 : 1)
