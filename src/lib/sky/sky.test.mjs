// Night sky test suite. Plain node — run with:  npm run test:sky
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  starLook, legalBrightness, brightnessFromSeed, sliderToBrightness, brightnessToSlider, SLIDER_MAX,
  CODE_STAR, ANCHOR_STAR, DIM_MAX, BRIGHT_MIN, BRIGHT_MAX,
} from './brightness.js'
import { codeStarPositions, validate, starsFromName, starWarnings, minDistanceToCodeStars, constellationPairs, bounds } from './constellations.js'
import { constellationSeed, skyStarSeed, SKY_CHART_SEED, skyStarRecords, planFamilyStars, familyWrites, familyCanon, constellationContent, FAMILY_FIELD } from './skySeed.js'
import { planSeedImport, buildImportWrites } from '../seedImport.js'
import { applyMergeOps } from '../seedMerge.js'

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
const SEED = JSON.parse(fs.readFileSync(new URL('../../../seed/ilema/ilema-sternbilder.json', import.meta.url)))
const close = (a, b, eps = 0.011) => Math.abs(a - b) <= eps

console.log('\n# The brightness scale')
test('dim tier endpoints, bright tier endpoints', () => {
  assert.deepEqual([starLook(0).diameter, starLook(0).opacity, starLook(0).colour], [0.32, 0.25, '#c9d4ef'])
  assert.deepEqual([starLook(0.45).diameter, starLook(0.45).opacity], [1.02, 0.8])
  assert.deepEqual([starLook(0.55).diameter, starLook(0.55).opacity, starLook(0.55).colour], [1.45, 0.85, '#ffe8c2'])
  assert.deepEqual([starLook(0.9).diameter, starLook(0.9).opacity], [2.1, 1])
  assert.equal(starLook(0.3).glowRadius, 0)
})
test('the anchor band 0.45–0.55 and anything above 0.90 are never produced', () => {
  assert.equal(legalBrightness(0.49), 0.45)
  assert.equal(legalBrightness(0.51), 0.55)
  assert.equal(legalBrightness(0.5, 'up'), 0.55)
  assert.equal(legalBrightness(0.5, 'down'), 0.45)
  assert.equal(legalBrightness(0.97), 0.9)
  assert.equal(legalBrightness(-1), 0)
  for (let b = 0; b <= 1; b += 0.01) {
    const v = legalBrightness(b)
    assert.ok(!(v > DIM_MAX && v < BRIGHT_MIN) && v <= BRIGHT_MAX, String(b))
  }
})
test('a lesser star never looks like an anchor or a code star', () => {
  for (let b = 0; b <= 0.9; b += 0.005) {
    const l = starLook(b)
    if (l.tier === 'dim') assert.ok(l.diameter < ANCHOR_STAR.diameter && l.colour !== ANCHOR_STAR.colour)
    assert.ok(l.diameter < CODE_STAR.diameter)
    assert.ok(l.glowRadius < CODE_STAR.glowRadius)
    assert.ok(l.colour !== CODE_STAR.colour)
  }
  // the glow grows with brightness
  assert.ok(starLook(0.9).glowRadius > starLook(0.6).glowRadius)
})
test('the slider skips the band and stops at 0.90', () => {
  assert.equal(SLIDER_MAX, 0.8)
  assert.equal(sliderToBrightness(0.45), 0.45)
  assert.equal(sliderToBrightness(0.451), 0.551)
  assert.equal(sliderToBrightness(0.8), 0.9)
  assert.equal(sliderToBrightness(5), 0.9)
  for (let p = 0; p <= 0.8; p += 0.01) {
    const b = sliderToBrightness(p)
    assert.ok(!(b > DIM_MAX && b < BRIGHT_MIN) && b <= BRIGHT_MAX)
    assert.ok(close(brightnessToSlider(b), p, 0.002))
  }
})
test('seed diameter/opacity → brightness; Edda & Petran (core 1.92) ≈ 0.8', () => {
  assert.ok(close(brightnessFromSeed(1.92), 0.803, 0.002))
  for (const [, , d, o] of SEED.sky_chart.soul_stars) {
    const b = brightnessFromSeed(d, o)
    assert.ok(b <= DIM_MAX)
    const l = starLook(b)
    assert.ok(close(l.diameter, d, 0.02) && close(l.opacity, o, 0.02), `${d}/${o} → ${b} → ${l.diameter}/${l.opacity}`)
  }
})

console.log('\n# Constellations')
const CONS = SEED.constellations.map((c) => constellationContent(c))
test('all 12 constellations validate ✓ (heights spell the god\'s name)', () => {
  assert.equal(CONS.length, 12)
  for (const c of CONS) assert.ok(validate(c).ok, `${c.god_name}: ${validate(c).decoded}`)
})
test('code stars at (anchor.x + cumulative gaps, anchor.y − height)', () => {
  const n = CONS.find((c) => c.god_name === 'Nargea')
  const p = codeStarPositions(n)
  assert.deepEqual([p[0].x, p[0].y], [449.12 + 13, 255.77 - 28])
  assert.ok(close(p[1].x, 449.12 + 20, 1e-9))
  assert.equal(p.map((x) => x.letter).join(''), 'NARGEA')
})
test('"Höhen aus Namen berechnen" keeps the gaps', () => {
  const k = CONS.find((c) => c.god_name === 'Kordea')
  const broken = { ...k, stars: k.stars.map((s) => ({ ...s, height: 4 })) }
  assert.equal(validate(broken).ok, false)
  const fixed = { ...k, stars: starsFromName(k.god_name, broken.stars) }
  assert.ok(validate(fixed).ok)
  assert.deepEqual(fixed.stars.map((s) => s.gap), k.stars.map((s) => s.gap))
})
test('pairs: six partner pairs, side by side', () => {
  const pairs = constellationPairs(CONS)
  assert.equal(pairs.length, 6)
  assert.ok(pairs.every(([a, b]) => a.sky_anchor.x < b.sky_anchor.x))
})
test('the seed sky has no warnings; the warnings fire when they should', () => {
  const stars = skyStarRecords(SEED)
  assert.equal(stars.length, 952)
  for (const s of stars) assert.deepEqual(starWarnings(s, CONS), [], `${s.key}`)
  assert.ok(Math.min(...stars.map((s) => minDistanceToCodeStars(s, CONS))) >= 3)
  const n = CONS.find((c) => c.god_name === 'Nargea')
  const p = codeStarPositions(n)[2]
  assert.equal(starWarnings({ x: p.x + 1, y: p.y, brightness: 0.2 }, CONS)[0].type, 'near')
  const bb = bounds(n)
  const mid = { x: (bb.x0 + bb.x1) / 2, y: bb.y1 - 1, brightness: 0.7 }
  assert.ok(starWarnings(mid, CONS).some((w) => w.type === 'inside'))
  assert.ok(!starWarnings({ ...mid, brightness: 0.3 }, CONS).some((w) => w.type === 'inside'))
})

console.log('\n# Import')
test('first import: 12 constellations, 952 stars (950 unnamed + Edda & Petran ≈ 0.8), 1 chart', () => {
  const chars = [{ id: 'c-n', name: 'Nargea', card: {} }, { id: 'c-e', name: 'Edda', card: {} }]
  const pc = planSeedImport(constellationSeed(chars), SEED, [])
  const ps = planSeedImport(skyStarSeed(chars), SEED, [])
  const pk = planSeedImport(SKY_CHART_SEED, SEED, [])
  assert.deepEqual([pc.counts.neu, ps.counts.neu, pk.counts.neu], [12, 952, 1])
  const wc = buildImportWrites(constellationSeed(chars), pc)
  assert.equal(wc.creates.find((c) => c.god_name === 'Nargea').character_id, 'c-n')
  assert.equal(wc.creates.find((c) => c.god_name === 'Horkus').character_id, null)
  const ws = buildImportWrites(skyStarSeed(chars), ps)
  const named = ws.creates.filter((s) => s.name)
  assert.deepEqual(named.map((s) => s.name), ['Edda', 'Petran'])
  assert.ok(named.every((s) => close(s.brightness, 0.8, 0.01)))
  assert.deepEqual(named[0].character_ids, ['c-e'])
  assert.equal(ws.creates.filter((s) => !s.name).length, 950)
  assert.ok(ws.creates.filter((s) => !s.name).every((s) => s.brightness <= 0.45 && s.origin === 'seed'))
  const wk = buildImportWrites(SKY_CHART_SEED, pk)
  assert.deepEqual([wk.creates[0].width, wk.creates[0].height, wk.creates[0].code_rules.step_units], [538.29, 380.61, 2])
  // re-import → unchanged; a moved star I edited becomes a conflict only if the seed changed it too
  const rows = ws.creates.map((c, i) => ({ id: `s${i}`, ...c }))
  rows[5] = { ...rows[5], x: rows[5].x + 10 }
  const again = planSeedImport(skyStarSeed(chars), SEED, rows)
  assert.equal(again.counts.unveraendert, 952)
})
test('Familiensterne: Amrex → Nargea (Feuer) from the canon, only if empty', () => {
  assert.deepEqual(familyCanon(SEED), [{ name: 'Amrex', element: 'Fire' }])
  const idFor = (el) => (el === 'Fire' ? 'k-nargea' : null)
  const label = () => 'Nargea (Feuer)'
  const amrex = { id: 'c-a', name: 'Amrex', card: {} }
  const items = planFamilyStars(SEED, [amrex], idFor, label)
  assert.equal(items[0].status, 'ergaenzt')
  const w = familyWrites(items, '1')
  const after = applyMergeOps(amrex, w.updates[0].ops, w.updates[0].meta)
  assert.equal(after.card.family_constellation_id, 'k-nargea')
  // mine stays
  const mine = { id: 'c-a', name: 'Amrex', card: { family_constellation_id: 'k-other' } }
  assert.equal(planFamilyStars(SEED, [mine], idFor, label)[0].status, 'unveraendert')
  assert.equal(planFamilyStars(SEED, [mine], idFor, label)[0].fields[0].action, 'keep')
  // no Amrex card → listed, nothing written
  assert.equal(planFamilyStars(SEED, [], idFor, label)[0].status, 'uebersprungen')
  // re-import after the fill → unchanged
  assert.equal(planFamilyStars(SEED, [after], idFor, label)[0].status, 'unveraendert')
  void FAMILY_FIELD
})

console.log(`\n${failed === 0 ? 'PASS ✅' : 'FAIL ❌'} (${passed} passed, ${failed} failed)`)
process.exit(failed === 0 ? 0 : 1)
