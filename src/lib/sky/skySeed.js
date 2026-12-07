// Seed adapters for seed/ilema/ilema-sternbilder.json (upsert mode, see
// seedImport.js) + the "Familiensterne" prefill (merge mode, see seedMerge.js).
//   constellations ← the 12 constellations (key: god)
//   sky_stars      ← 950 soul stars, unnamed (key: soul:<i>)
//                    + the 2 extra stars "Edda" / "Petran" (key: extra:<i>)
//   sky_chart      ← width, height, code rules (key: chart)
// Brightness comes from the ONE shared scale (brightness.js).
import { brightnessFromSeed } from './brightness.js'
import { planField, buildRecordWrites } from '../seedMerge.js'

export const SKY_FILE = 'ilema-sternbilder.json'
// The extra stars carry no size in the seed; measured from the PDF chart:
export const EXTRA_STAR_DIAMETER = 1.92
export const EXTRA_STAR_NAMES = ['Edda', 'Petran']

const str = (v) => (v == null ? '' : String(v))
const num = (v, d = 0) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d)
const norm = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase()
const namesOf = (c) => [c.name, ...(Array.isArray(c?.card?.aliases) ? c.card.aliases : [])]
const uniqueByName = (rows, name) => {
  const hits = rows.filter((c) => namesOf(c).some((n) => norm(n) === norm(name)))
  return hits.length === 1 ? hits[0] : null
}

// --- constellations -------------------------------------------------------------------

export function cleanStars(stars) {
  return (Array.isArray(stars) ? stars : []).map((s) => ({
    gap: num(s?.gap),
    height: num(s?.height),
    letter: str(s?.letter).toUpperCase(),
  }))
}
export function constellationContent(row) {
  return {
    god_name: str(row?.god_name ?? row?.god),
    element_en: str(row?.element_en),
    element_de: str(row?.element_de),
    pair_partner: str(row?.pair_partner),
    root: str(row?.root),
    colour: str(row?.colour),
    stars: cleanStars(row?.stars),
    sky_anchor: { x: num(row?.sky_anchor?.x), y: num(row?.sky_anchor?.y) },
  }
}

// characters: to link each constellation to its god's card when one exists.
export function constellationSeed(characters = []) {
  return {
    id: 'constellations',
    file: SKY_FILE,
    label: 'Sternbilder',
    table: 'constellations',
    records: (json) => (json?.constellations || []).map((c, i) => ({ ...c, _order: i })),
    version: (json) => json?.version ?? '',
    key: (rec) => rec.god,
    toRow: (rec) => constellationContent(rec),
    content: (row) => constellationContent(row),
    createOnly: (rec) => ({ sort_order: rec._order ?? 0, character_id: uniqueByName(characters, rec.god)?.id ?? null }),
    fields: [
      ['god_name', 'Gott'],
      ['element_de', 'Element'],
      ['colour', 'Farbe'],
      ['stars', 'Sterne (Abstand / Höhe / Buchstabe)'],
      ['sky_anchor', 'Ankerstern'],
      ['pair_partner', 'Paarpartner'],
      ['root', 'Wurzel'],
    ],
    describe: (r) => `${r.god_name || r.god} (${r.element_de})`,
  }
}

// --- sky stars ---------------------------------------------------------------------------

export function skyStarContent(row) {
  return {
    x: num(row?.x),
    y: num(row?.y),
    brightness: num(row?.brightness),
    name: str(row?.name),
    notes: str(row?.notes),
    origin: row?.origin === 'user' ? 'user' : 'seed',
  }
}

// Soul stars + extra stars as seed records with their brightness already mapped.
export function skyStarRecords(json) {
  const chart = json?.sky_chart || {}
  const fmt = chart.soul_stars_format || ['x', 'y', 'diameter', 'opacity']
  const at = (arr, k) => arr[fmt.indexOf(k)]
  const souls = (chart.soul_stars || []).map((s, i) => ({
    key: `soul:${i}`,
    x: num(at(s, 'x')),
    y: num(at(s, 'y')),
    brightness: brightnessFromSeed(at(s, 'diameter'), at(s, 'opacity')),
    name: '',
    notes: '',
    origin: 'seed',
  }))
  const extras = (chart.extra_stars || []).map((s, i) => ({
    key: `extra:${i}`,
    x: num(s.x),
    y: num(s.y),
    brightness: brightnessFromSeed(EXTRA_STAR_DIAMETER),
    name: EXTRA_STAR_NAMES[i] || '',
    notes: str(s.label),
    origin: 'seed',
  }))
  return [...souls, ...extras]
}

export function skyStarSeed(characters = []) {
  return {
    id: 'sky_stars',
    file: SKY_FILE,
    label: 'Sterne am Himmel',
    table: 'sky_stars',
    records: skyStarRecords,
    version: (json) => json?.version ?? '',
    key: (rec) => rec.key,
    toRow: (rec) => skyStarContent(rec),
    content: (row) => skyStarContent(row),
    // A named star links to the card of the same name, if there is exactly one.
    createOnly: (rec) => {
      const c = rec.name ? uniqueByName(characters, rec.name) : null
      return { character_ids: c ? [c.id] : [] }
    },
    fields: [
      ['x', 'x'],
      ['y', 'y'],
      ['brightness', 'Helligkeit'],
      ['name', 'Name'],
      ['notes', 'Notizen'],
    ],
    describe: (r) => (r.name ? `${r.name} (${r.x}, ${r.y})` : `Stern (${r.x}, ${r.y}) · ${r.brightness}`),
  }
}

// --- the chart ------------------------------------------------------------------------------

export function chartContent(row) {
  const r = row?.code_rules || {}
  return {
    width: num(row?.width),
    height: num(row?.height),
    note: str(row?.note),
    code_rules: {
      step_units: num(r.step_units, 2),
      rule: str(r.rule),
      constraints: Array.isArray(r.constraints) ? r.constraints.map(str) : [],
      canon: Array.isArray(r.canon) ? r.canon.map(str) : [],
      layout_choices: Array.isArray(r.layout_choices) ? r.layout_choices.map(str) : [],
      min_distance_soul_to_code_star: num(r.min_distance_soul_to_code_star, 3),
    },
  }
}
export const SKY_CHART_SEED = {
  id: 'sky_chart',
  file: SKY_FILE,
  label: 'Himmelskarte',
  table: 'sky_chart',
  records: (json) =>
    json?.sky_chart
      ? [
          {
            key: 'chart',
            width: json.sky_chart.width,
            height: json.sky_chart.height,
            note: json.sky_chart.note,
            code_rules: { ...(json.code || {}), min_distance_soul_to_code_star: json.sky_chart.min_distance_soul_to_code_star },
          },
        ]
      : [],
  version: (json) => json?.version ?? '',
  key: (rec) => rec.key,
  toRow: (rec) => chartContent(rec),
  content: (row) => chartContent(row),
  fields: [
    ['width', 'Breite'],
    ['height', 'Höhe'],
    ['note', 'Hinweis'],
    ['code_rules', 'Code-Regeln'],
  ],
  describe: (r) => `Himmelskarte ${r.width} × ${r.height}`,
}

// --- Familiensterne (from the seed's canon: "Amrex's family stars lie in Fire") -------

export const FAMILY_FIELD = 'card.family_constellation_id'
export function familyCanon(json) {
  const out = []
  for (const line of json?.code?.canon || []) {
    const m = String(line).match(/^(.+?)['’]s family stars lie in (.+?)\.?$/i)
    if (m) out.push({ name: m[1].trim(), element: m[2].trim() })
  }
  return out
}

// → items in seedMerge shape: { key, rec, status, row, fields, label, value }
//   constellationIdFor(element_en) → the existing or planned constellation id.
export function planFamilyStars(json, characters, constellationIdFor, labelFor) {
  const items = []
  for (const f of familyCanon(json)) {
    const key = `family:${f.name}`
    const card = uniqueByName(characters, f.name)
    const cid = constellationIdFor(f.element)
    if (!card || !cid) {
      items.push({ key, rec: f, status: 'uebersprungen', fields: [], reason: !card ? `keine eindeutige Karte „${f.name}“` : `kein Sternbild „${f.element}“` })
      continue
    }
    const own = card.card?.seed_meta?.[SKY_FILE]
    const meta = own?.key === key ? own : null
    const field = planField(card, { path: FAMILY_FIELD, label: 'Familiensterne', mode: 'fill', value: cid, show: labelFor(cid) }, meta)
    const status = field.action === 'fill' || field.action === 'update' ? 'ergaenzt' : field.action === 'conflict' ? 'konflikt' : 'unveraendert'
    items.push({ key, rec: f, status, kind: status === 'konflikt' ? 'field' : undefined, row: card, fields: [field], seedHash: `${f.name}:${f.element}` })
  }
  return items
}

export function familyWrites(items, version, decisions = {}) {
  const adapter = { section: 'family', file: SKY_FILE, metaPath: 'card.seed_meta' }
  return buildRecordWrites(adapter, items.filter((i) => i.row), { fieldChoices: decisions, version, create: () => ({}) })
}
