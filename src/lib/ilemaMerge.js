// Merging seed/ilema/ilema-orte.json + ilema-pantheon.json into the ACTIVE
// project's existing data (seedMerge.js rules). Pure: data in, plan out.
//   Regionen        ← orte.regions        (description, fill only if empty)
//   Orte            ← orte.places         (place cards)
//   Gottheiten      ← pantheon.gods       (character cards, role deity)
//   Beziehungen     ← pantheon.relationships (created if missing; never changed)
//   Kapiteltitel    ← orte.chapter_titles (chapters.praemali_title, matched by
//                                          GERMAN title in Book 1, not number)
// Imported text stays English; labels are German.
import {
  planRecords,
  planField,
  buildRecordWrites,
  missingFromSeed,
  countItems,
  makeBlock,
  getPath,
} from './seedMerge.js'
import { findDuplicate, findReverseConflict } from './relationships.js'

export const ORTE_FILE = 'ilema-orte.json'
export const PANTHEON_FILE = 'ilema-pantheon.json'
export const ORTSREGISTER_BLOCK = makeBlock('Aus dem Ortsregister:', 'Ortsregister')
export const PANTHEON_BLOCK = makeBlock('Aus dem Pantheon-Dokument:', 'Pantheon-Dokument')

const norm = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase()
const aliasesOf = (row) => (Array.isArray(row?.card?.aliases) ? row.card.aliases : [])
const REGION_COLOURS = ['#e0b341', '#5fa8d3', '#7bc47f', '#d9735b', '#a98bd4', '#4fb5a5']

export const SECTION_LABELS = {
  regions: 'Regionen',
  places: 'Orte',
  gods: 'Gottheiten',
  relationships: 'Beziehungen',
  chapterTitles: 'Praemali-Kapiteltitel',
}

// --- adapters -----------------------------------------------------------------------

export function regionDescription(r) {
  const head = [r.meaning, r.compass].filter(Boolean).join(' — ')
  return [head, r.description].filter(Boolean).join('\n')
}

const REGION_ADAPTER = {
  section: 'regions',
  file: ORTE_FILE,
  metaPath: 'seed_meta',
  key: (r) => r.name,
  names: (r) => [r.name],
  rowNames: (row) => [row.name],
  label: (r) => r.name,
  fields: (r) => [{ path: 'description', label: 'Beschreibung', mode: 'fill', value: regionDescription(r) }],
}

export function placeDescription(p) {
  return [p.meaning, p.location].filter(Boolean).join(' — ')
}

function placeAdapter(regionIdFor) {
  return {
    section: 'places',
    file: ORTE_FILE,
    metaPath: 'card.seed_meta',
    key: (p) => p.name,
    names: (p) => [p.name, ...(p.aliases || [])],
    rowNames: (row) => [row.name, ...aliasesOf(row)],
    label: (p) => p.name,
    fields: (p, row) => {
      const regionId = p.region ? regionIdFor(p.region) : null
      return [
        { path: 'place_type', label: 'Art des Orts', mode: 'fill', value: p.place_type || '' },
        { path: 'region_id', label: 'Region', mode: 'fill', value: regionId || null, show: p.region || '' },
        { path: 'language_name', label: 'Sprachform / Etymologie', mode: 'fill', value: p.meaning || '' },
        { path: 'card.description', label: 'Kurzbeschreibung', mode: 'fill', value: placeDescription(p) },
        // The seed's own name joins the aliases when the card is called otherwise.
        { path: 'card.aliases', label: 'Aliase', mode: 'union', value: [p.name, ...(p.aliases || [])], exclude: row ? [row.name] : [p.name] },
        { path: 'card.notes', label: 'Notizen (Ortsregister)', mode: 'block', block: ORTSREGISTER_BLOCK, value: p.etymology_notes || '' },
      ]
    },
  }
}

export function godLanguageName(g) {
  return [g.root, g.meaning].filter(Boolean).join(' — ')
}
export function godNotesBlock(g) {
  return [
    g.group && `Gruppe: ${g.group}`,
    g.domain && `Domäne: ${g.domain}`,
    g.suffix && `Suffix: ${g.suffix}`,
    g.pair_partner && `Paarpartner: ${g.pair_partner}`,
    g.notes && g.notes,
  ]
    .filter(Boolean)
    .join('\n')
}

const GOD_ADAPTER = {
  section: 'gods',
  file: PANTHEON_FILE,
  metaPath: 'card.seed_meta',
  key: (g) => g.name,
  names: (g) => [g.name, ...(g.aliases || [])],
  rowNames: (row) => [row.name, ...aliasesOf(row)],
  label: (g) => g.name,
  // NOT written: titles (the author's), per-book status, book appearances.
  fields: (g, row) => [
    { path: 'role', label: 'Rolle', mode: 'fill', value: 'deity', show: 'Gottheit' },
    { path: 'card.sex', label: 'Geschlecht', mode: 'fill', value: g.presents_as || '' },
    { path: 'language_name', label: 'Sprachform / Etymologie', mode: 'fill', value: godLanguageName(g) },
    { path: 'card.aliases', label: 'Aliase', mode: 'union', value: [g.name, ...(g.aliases || [])], exclude: row ? [row.name] : [g.name] },
    { path: 'card.notes', label: 'Notizen (Pantheon)', mode: 'block', block: PANTHEON_BLOCK, value: godNotesBlock(g) },
  ],
}

const CHAPTER_ADAPTER = {
  section: 'chapterTitles',
  file: ORTE_FILE,
  metaPath: 'seed_meta',
  key: (t) => `${t.book}:${t.title_de}`,
  label: (t) => `${t.title_de} → ${t.title_praemali}`,
  fields: (t) => [
    { path: 'praemali_title', label: 'Praemali-Titel', mode: 'fill', value: t.title_praemali || '' },
    { path: 'praemali_etymology', label: 'Etymologie', mode: 'fill', value: t.etymology || '' },
  ],
}

// --- the whole plan -------------------------------------------------------------------

// data: { regions, places, characters, relationships, chapters, books }
// decisions: { targets: { "<section>:<key>": rowId | 'skip' },
//              fields:  { "<section>:<key>|<path>": 'mine' | 'new' },
//              assign:  { "<chapter title key>": chapterId | '' } }
// newId(section, key) must return the SAME id for the same pair across calls.
export function planIlemaMerge({ orte, pantheon, data, decisions = {}, newId }) {
  const targets = decisions.targets || {}
  const sectionTargets = (section) =>
    Object.fromEntries(
      Object.entries(targets)
        .filter(([k]) => k.startsWith(`${section}:`))
        .map(([k, v]) => [k.slice(section.length + 1), v]),
    )
  const out = { sections: {}, files: {} }

  // Regionen
  const regionRecords = orte?.regions || []
  const regionItems = orte ? planRecords(REGION_ADAPTER, regionRecords, data.regions || [], { targets: sectionTargets('regions'), newId }) : []
  out.sections.regions = finish(REGION_ADAPTER, regionItems, regionRecords, data.regions || [])

  // Region ids for places: an existing region of that name (unique), or the one
  // this import creates.
  const regionIdFor = (name) => {
    const k = norm(name)
    const matches = (data.regions || []).filter((r) => norm(r.name) === k)
    if (matches.length === 1) return matches[0].id
    const item = regionItems.find((it) => norm(it.rec.name) === k)
    if (item?.row) return item.row.id
    if (item?.status === 'neu') return item.id
    return null
  }

  // Orte
  const placeRecords = orte?.places || []
  const PLACE_ADAPTER = placeAdapter(regionIdFor)
  const placeItems = orte ? planRecords(PLACE_ADAPTER, placeRecords, data.places || [], { targets: sectionTargets('places'), newId }) : []
  out.sections.places = finish(PLACE_ADAPTER, placeItems, placeRecords, data.places || [])
  out.regionIdFor = regionIdFor

  // Gottheiten
  const godRecords = pantheon?.gods || []
  const godItems = pantheon ? planRecords(GOD_ADAPTER, godRecords, data.characters || [], { targets: sectionTargets('gods'), newId }) : []
  out.sections.gods = finish(GOD_ADAPTER, godItems, godRecords, data.characters || [])

  // Beziehungen (need the god → character id map after the decisions)
  const godId = (name) => {
    const it = godItems.find((x) => norm(x.rec.name) === norm(name))
    if (!it) {
      const c = (data.characters || []).filter((ch) => [ch.name, ...aliasesOf(ch)].some((n) => norm(n) === norm(name)))
      return c.length === 1 ? c[0].id : null
    }
    if (it.row) return it.row.id
    if (it.status === 'neu') return it.id
    return null
  }
  const relItems = []
  const planned = []
  for (const r of pantheon?.relationships || []) {
    const key = `${r.from}→${r.to}:${r.type}`
    const type = norm(r.type) === 'elternteil' ? 'elternteil' : norm(r.type) === 'geschwister' ? 'geschwister' : norm(r.type)
    const from = godId(r.from)
    const to = godId(r.to)
    const base = { key, rec: r, type, from_character_id: from, to_character_id: to }
    if (!from || !to) {
      relItems.push({ ...base, status: 'uebersprungen', reason: `${!from ? r.from : r.to} wird nicht angelegt oder ist noch nicht entschieden` })
      continue
    }
    const rel = { from_character_id: from, to_character_id: to, type }
    const existing = data.relationships || []
    if (findDuplicate(existing, rel) || findDuplicate(planned, rel)) {
      relItems.push({ ...base, status: 'unveraendert', reason: 'existiert schon' })
      continue
    }
    if (findReverseConflict(existing, rel)) {
      relItems.push({ ...base, status: 'unveraendert', reason: 'existiert schon in umgekehrter Richtung — nicht verändert' })
      continue
    }
    planned.push(rel)
    relItems.push({ ...base, status: 'neu', id: newId ? newId('relationships', key) : undefined })
  }
  out.sections.relationships = {
    items: relItems,
    counts: { neu: 0, ergaenzt: 0, unveraendert: 0, konflikt: 0, uebersprungen: 0, ...tally(relItems) },
    missing: [],
  }

  // Praemali-Kapiteltitel: Book 1 chapters by GERMAN title.
  const book1 = (data.books || [])[0]?.id ?? null
  const chapters = data.chapters || []
  const book1Chapters = chapters.filter((c) => (c.book ?? null) === book1)
  const assign = decisions.assign || {}
  const titleItems = []
  for (const t of orte?.chapter_titles || []) {
    const key = CHAPTER_ADAPTER.key(t)
    const fieldsFor = (row) => {
      const own = row.seed_meta?.[ORTE_FILE]
      const meta = own?.key === key ? own : null
      return CHAPTER_ADAPTER.fields(t).map((s) => planField(row, s, meta))
    }
    const byProv = chapters.find((c) => c.seed_meta?.[ORTE_FILE]?.key === key)
    const matches = byProv ? [byProv] : t.book === 1 ? book1Chapters.filter((c) => norm(c.title) === norm(t.title_de)) : []
    let row = matches.length === 1 ? matches[0] : null
    let assigned = false
    if (!row && matches.length > 1) {
      const pick = targets[`chapterTitles:${key}`]
      row = pick && pick !== 'skip' ? matches.find((c) => c.id === pick) : null
      if (!row) {
        titleItems.push({ key, rec: t, status: 'konflikt', kind: 'match', candidates: matches, fields: [], skipped: pick === 'skip' })
        continue
      }
    }
    if (!row) {
      // A chapter already holding ANOTHER register title cannot be assigned.
      const chosen = assign[key] ? chapters.find((c) => c.id === assign[key] && !takenByOther(c, key)) : null
      if (!chosen) {
        titleItems.push({ key, rec: t, status: 'offen', fields: [] })
        continue
      }
      row = chosen
      assigned = true
    }
    const fields = fieldsFor(row)
    const status = fields.some((f) => f.action === 'conflict')
      ? 'konflikt'
      : fields.some((f) => f.action === 'fill' || f.action === 'update')
        ? 'ergaenzt'
        : 'unveraendert'
    titleItems.push({
      key,
      rec: t,
      status,
      kind: status === 'konflikt' ? 'field' : undefined,
      row,
      assigned,
      fields,
      seedHash: JSON.stringify([t.title_praemali, t.etymology]),
    })
  }
  out.sections.chapterTitles = {
    items: titleItems,
    counts: { neu: 0, ergaenzt: 0, unveraendert: 0, konflikt: 0, offen: 0, ...tally(titleItems) },
    missing: [],
  }

  out.files = {
    [ORTE_FILE]: { version: orte?.version ?? '', sections: ['regions', 'places', 'chapterTitles'] },
    [PANTHEON_FILE]: { version: pantheon?.version ?? '', sections: ['gods', 'relationships'] },
  }
  return out
}

// Does this chapter already carry a Praemali title from another register entry?
export function takenByOther(chapter, key) {
  const k = chapter.seed_meta?.[ORTE_FILE]?.key
  return k != null && k !== key
}

function tally(items) {
  const c = {}
  for (const it of items) c[it.status] = (c[it.status] || 0) + 1
  return c
}
function finish(adapter, items, records, rows) {
  return { items, counts: countItems(items), missing: missingFromSeed(adapter, records, rows), adapter }
}

// --- writes -----------------------------------------------------------------------------

// → { regions, places, characters, relationships, chapters } each
//   { creates, updates }, plus logs: [{ file, version, counts }]
export function buildIlemaWrites(plan, { decisions = {}, orte, pantheon, now = new Date().toISOString() } = {}) {
  const fieldChoices = (section) =>
    Object.fromEntries(
      Object.entries(decisions.fields || {})
        .filter(([k]) => k.startsWith(`${section}:`))
        .map(([k, v]) => [k.slice(section.length + 1), v]),
    )
  const S = plan.sections
  let colourIdx = 0
  const regions = buildRecordWrites(S.regions.adapter, S.regions.items, {
    fieldChoices: fieldChoices('regions'),
    version: orte?.version,
    now,
    create: (r) => ({ name: r.name, colour: REGION_COLOURS[colourIdx++ % REGION_COLOURS.length], description: regionDescription(r) }),
  })
  const places = buildRecordWrites(S.places.adapter, S.places.items, {
    fieldChoices: fieldChoices('places'),
    version: orte?.version,
    now,
    create: (p) => ({
      name: p.name,
      name_final: true,
      place_type: p.place_type || '',
      region_id: p.region ? plan.regionIdFor(p.region) : null,
      language_name: p.meaning || '',
      coords: null, // not placed: shows up in the map's "noch nicht platziert" list
      card: {
        description: placeDescription(p),
        aliases: [...(p.aliases || [])],
        ...(p.etymology_notes
          ? { notes: [ORTSREGISTER_BLOCK.start, p.etymology_notes.trim(), ORTSREGISTER_BLOCK.end].join('\n') }
          : {}),
      },
    }),
  })
  const characters = buildRecordWrites(S.gods.adapter, S.gods.items, {
    fieldChoices: fieldChoices('gods'),
    version: pantheon?.version,
    now,
    create: (g) => ({
      name: g.name,
      name_final: true,
      role: 'deity',
      language_name: godLanguageName(g),
      card: {
        sex: g.presents_as || '',
        aliases: [...(g.aliases || [])],
        notes: [PANTHEON_BLOCK.start, godNotesBlock(g), PANTHEON_BLOCK.end].join('\n'),
      },
    }),
  })
  const relationships = {
    creates: S.relationships.items
      .filter((it) => it.status === 'neu')
      .map((it) => ({
        id: it.id,
        from_character_id: it.from_character_id,
        to_character_id: it.to_character_id,
        type: it.type,
        note: it.rec.note || '',
        uncertain: false,
      })),
    updates: [],
  }
  // Chapter titles: assigned/matched ones; unassigned stay for later.
  const chapterAdapter = { section: 'chapterTitles', file: ORTE_FILE, metaPath: 'seed_meta' }
  const chapters = buildRecordWrites(
    chapterAdapter,
    S.chapterTitles.items.filter((it) => it.row),
    { fieldChoices: fieldChoices('chapterTitles'), version: orte?.version, now, create: () => ({}) },
  )

  const counts = (section) => {
    const c = { ...S[section].counts }
    if (S[section].missing?.length) c.nicht_mehr_in_quelle = S[section].missing.length
    return c
  }
  const logs = []
  if (orte) logs.push({ file: ORTE_FILE, version: String(orte.version ?? ''), counts: { sections: { regions: counts('regions'), places: counts('places'), chapterTitles: counts('chapterTitles') } } })
  if (pantheon) logs.push({ file: PANTHEON_FILE, version: String(pantheon.version ?? ''), counts: { sections: { gods: counts('gods'), relationships: counts('relationships') } } })
  return { regions, places, characters, relationships, chapters, logs }
}

// Creates + updates (an update without ops still records a conflict decision).
export const writeCount = (w) =>
  ['regions', 'places', 'characters', 'relationships', 'chapters'].reduce(
    (n, t) => n + (w[t]?.creates?.length || 0) + (w[t]?.updates?.length || 0),
    0,
  )

// For the preview: the fields an item would write, and those it leaves alone.
export function describeItem(item) {
  const writes = item.fields.filter((f) => f.action === 'fill' || f.action === 'update' || (f.mode === 'union' && f.adds?.length))
  const kept = item.fields.filter((f) => f.action === 'keep')
  return { writes, kept }
}

export { getPath }
