// Character titles ("Titel") test suite. Plain node — run with:
//   npm run test:titles
// Covers the title list helpers, search matching, reorder, and that titles
// reach the world-data JSON and the book PDF's per-chapter info page — and
// that titles are NOT link targets in the prose.
import assert from 'node:assert/strict'
import {
  characterTitles,
  primaryTitle,
  matchingTitle,
  characterSearchMatch,
  truncate,
  moveItem,
} from './titles.js'
import { buildWorldJson } from './export/worldJson.js'
import { infoPageNodes } from './export/book.js'
import { makeResolver, extractHashRefs } from './hashlinks.js'
import { cardPdfNodes } from './export/cardPdf.js'
import { CHARACTER_CONFIG, PLACE_CONFIG } from '../components/cardConfig.js'

let passed = 0
let failed = 0
function test(name, fn) {
  try {
    fn()
    passed++
    console.log(`  ✓ ${name}`)
  } catch (e) {
    failed++
    console.log(`  ✗ ${name}\n    ${e.message}`)
  }
}

const VARLEA = {
  id: 'v', name: 'Varlea', name_final: true,
  card: { titles: ['Herrin der Stürme', '  ', 'Die Unbeugsame', 'Hüterin des Nordtors'], aliases: ['Die Graue'] },
}
const PLAIN = { id: 'p', name: 'Brend', name_final: true, card: {} }

console.log('\n# The title list')

test('titles are cleaned and keep their order; the first is primary', () => {
  assert.deepEqual(characterTitles(VARLEA), ['Herrin der Stürme', 'Die Unbeugsame', 'Hüterin des Nordtors'])
  assert.equal(primaryTitle(VARLEA), 'Herrin der Stürme')
  assert.deepEqual(characterTitles(PLAIN), [])
  assert.equal(primaryTitle(PLAIN), '')
  assert.deepEqual(characterTitles({ card: { titles: 'kein Array' } }), [])
})

test('reordering moves the chosen title to the top', () => {
  const list = characterTitles(VARLEA)
  assert.deepEqual(moveItem(list, 2, 0), ['Hüterin des Nordtors', 'Herrin der Stürme', 'Die Unbeugsame'])
  assert.deepEqual(moveItem(list, 0, 1), ['Die Unbeugsame', 'Herrin der Stürme', 'Hüterin des Nordtors'])
  assert.deepEqual(moveItem(list, 0, 9), list) // out of range: unchanged
})

test('long titles are cut with an ellipsis', () => {
  assert.equal(truncate('Hüterin des Nordtors und aller Pässe dahinter', 20), 'Hüterin des Nordtor…')
  assert.equal(truncate('kurz', 20), 'kurz')
})

console.log('\n# Search')

test('part of a title finds the character (case-insensitive)', () => {
  assert.equal(matchingTitle(VARLEA, 'stürm'), 'Herrin der Stürme')
  assert.equal(matchingTitle(VARLEA, 'NORDTOR'), 'Hüterin des Nordtors')
  assert.equal(matchingTitle(VARLEA, 'zzz'), null)
})

test('search reports HOW it matched: name first, then alias, then title', () => {
  assert.deepEqual(characterSearchMatch(VARLEA, 'varl'), { via: 'name', text: 'Varlea' })
  assert.deepEqual(characterSearchMatch(VARLEA, 'graue'), { via: 'alias', text: 'Die Graue' })
  assert.deepEqual(characterSearchMatch(VARLEA, 'unbeug'), { via: 'title', text: 'Die Unbeugsame' })
  assert.equal(characterSearchMatch(PLAIN, 'stürm'), null)
})

test('a title is NOT a link target in the prose', () => {
  const resolver = makeResolver([VARLEA], [])
  const refs = extractHashRefs('#Herrin der Stürme kam. #Varlea ging. #Die Graue blieb.', resolver)
  assert.equal(refs[0].resolved, false) // "#Herrin" is not a card
  assert.equal(refs[1].card.name, 'Varlea')
  assert.equal(refs[2].card.name, 'Varlea') // an alias still links
})

console.log('\n# Exports')

test('world-data JSON: the card keeps the list, plus an explicit "titles"', () => {
  const json = buildWorldJson({ project: { id: 'x', name: 'Ilema' }, characters: [VARLEA, PLAIN] })
  const v = json.characters.find((c) => c.id === 'v')
  assert.deepEqual(v.titles, ['Herrin der Stürme', 'Die Unbeugsame', 'Hüterin des Nordtors'])
  assert.equal(v.card.titles.length, 4) // stored list untouched
  assert.deepEqual(json.characters.find((c) => c.id === 'p').titles, [])
})

test('book PDF info page: name with its primary title', () => {
  const snapshot = {
    characters: [VARLEA, PLAIN],
    places: [{ id: 'pl', name: 'Thalen' }],
    events: [],
    locations: [
      { chapter_id: 'c1', character_id: 'v', place_id: 'pl', end_place_id: null },
      { chapter_id: 'c1', character_id: 'p', place_id: null, presence: 'erwaehnt' },
    ],
  }
  let n = 0
  const nodes = infoPageNodes({ id: 'c1', number: 1, title: 'Sturm', body: '' }, snapshot, (p) => `${p}#${n++}`)
  const texts = nodes.map((x) => x.text)
  assert.equal(texts[texts.indexOf('Figuren (anwesend)') + 1], 'Varlea (Herrin der Stürme): Thalen')
  assert.equal(texts[texts.indexOf('Erwähnt') + 1], 'Brend') // no title, no brackets
})

test('character-card PDF: primary title beneath the name, the others below', () => {
  const texts = cardPdfNodes('character', VARLEA, CHARACTER_CONFIG).map((n) => n.text)
  assert.equal(texts[0], 'Varlea')
  assert.equal(texts[1], 'Herrin der Stürme')
  assert.equal(texts[2], 'Weitere Titel: Die Unbeugsame · Hüterin des Nordtors')
  const plain = cardPdfNodes('character', PLAIN, CHARACTER_CONFIG).map((n) => n.text)
  assert.equal(plain.some((t) => /Titel/.test(t)), false)
  // places carry no titles
  const place = cardPdfNodes('place', { name: 'Thalen', name_final: true, card: { titles: ['x'] } }, PLACE_CONFIG)
  assert.equal(place.some((n) => n.text === 'x'), false)
})

console.log(`\n${failed === 0 ? 'PASS ✅' : 'FAIL ❌'} (${passed} passed, ${failed} failed)`)
process.exit(failed === 0 ? 0 : 1)
