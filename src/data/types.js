// Data shapes — mirror SPEC §3 (Supabase tables). Every non-project record
// carries `project_id`. These factories define defaults in one place so the
// eventual Supabase implementation can return identical shapes.
//
// NOTE: `user_id` is kept on records for forward-compatibility with Supabase
// RLS, but is only ever assigned a placeholder locally. The Supabase service
// role key must NEVER reach the client — only the anon key + per-user auth.

export const LOCAL_USER_ID = 'local-user'

export const CHAPTER_STATUSES = ['entwurf', 'aktiv', 'überarbeitung', 'final']

// Worldbuilding card vocabularies (Phase 2).
// Roles are stored as stable keys; the UI shows the German labels. 'randfigur'
// is the lowest tier (very minor characters), below 'minor' (Nebenfigur).
export const CHARACTER_ROLES = ['protagonist', 'antagonist', 'companion', 'minor', 'randfigur', 'deity']
export const ROLE_LABELS = {
  protagonist: 'Protagonist',
  antagonist: 'Antagonist',
  companion: 'Begleiter',
  minor: 'Nebenfigur',
  randfigur: 'Randfigur',
  deity: 'Gottheit',
}
// Legacy single life status (characters.status column). Superseded by the
// per-book status in card.book_status; kept as the derived-status fallback.
export const CHARACTER_LIFE_STATUSES = ['lebt', 'tot', 'unbekannt']
// Suggested values for the free-text Geschlecht field (datalist).
export const SEX_SUGGESTIONS = ['männlich', 'weiblich', 'divers/sonstiges', 'unbekannt']

// Collision-resistant id without external deps.
export function newId() {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  return rand
}

export function nowIso() {
  return new Date().toISOString()
}

// projects — id, user_id, name, created_at, settings (json)
// settings.books holds the per-project book list: [{ id, title }]
export function makeProject({ name }) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    name: name?.trim() || 'Neues Projekt',
    created_at: nowIso(),
    settings: {
      conlang_enabled: false,
      books: [],
    },
  }
}

// chapters — id, project_id, book, number, title, version, status, pov,
//            summary, body (Markdown), updated_at
export function makeChapter({ project_id, book, number, title }) {
  return {
    id: newId(),
    project_id,
    book: book ?? null, // book id (see project.settings.books)
    number: number ?? 1,
    title: title?.trim() || 'Neues Kapitel',
    version: 1,
    status: 'entwurf',
    pov: '',
    summary: '',
    body: '', // MIRROR of the active version's body (source of truth: chapter_versions)
    active_version_id: null,
    updated_at: nowIso(),
  }
}

// chapter_versions — id, project_id, chapter_id, version_number, label, body.
// Versions hold ONLY the prose; all chapter metadata stays on the chapter row.
export function makeChapterVersion({ project_id, chapter_id, version_number, label, body }) {
  return {
    id: newId(),
    project_id,
    chapter_id,
    version_number: version_number ?? 1,
    label: label ?? `Version ${version_number ?? 1}`,
    body: body ?? '',
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// terrains — id, project_id, user_id, width, height, sea_level, heights
//            (base64 Uint8Array of per-cell height steps), terrain_types
//            (base64 Uint8Array of colour overrides, or null), settings, updated_at.
// One terrain per project (Phase 3, Stage A). Only the PROSE… no — only the
// per-cell heights are versioned data here; markers/timeline/routes (later
// stages) read places/character_locations and sit on top of this grid.
export function makeTerrain({ project_id, width, height, sea_level, heights, terrain_types, regions, settings }) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    width,
    height,
    sea_level: sea_level ?? 2,
    heights: heights ?? '',
    terrain_types: terrain_types ?? null,
    // Per-cell region-slot assignment (base64 Uint8Array), or null = unassigned.
    regions: regions ?? null,
    settings: settings ?? {},
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// regions — id, project_id, user_id, name, colour, created_at, updated_at.
// Map areas: a definition row per region; the per-cell assignment lives on the
// terrain (terrains.regions byte layer + settings.region_slots).
export function makeRegion({ project_id, name, colour, description }) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    name: name?.trim() || 'Region',
    colour: colour || '#e0b341',
    description: description ?? '',
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// geo_features — named geography (river/forest/mountain range/lake …) shown as
// a text label on the map (no marker pin) and #-linkable. coords {col,row}|null.
export const GEO_FEATURE_TYPES = ['fluss', 'wald', 'gebirge', 'see', 'sonstiges']
export const GEO_TYPE_LABELS = {
  fluss: 'Fluss',
  wald: 'Wald',
  gebirge: 'Gebirge',
  see: 'See',
  sonstiges: 'Sonstiges',
}
export function makeGeoFeature({ project_id, name, feature_type, description, coords, label_size }) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    name: name?.trim() || 'Neues Merkmal',
    feature_type: GEO_FEATURE_TYPES.includes(feature_type) ? feature_type : 'sonstiges',
    description: description ?? '',
    coords: coords ?? null,
    label_size: label_size || 'm',
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// routes — id, project_id, user_id, label, place_ids (ordered array),
//          colour, book, created_at, updated_at. Authored journey lines.
export function makeRoute({ project_id, label, colour, place_ids, book }) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    label: label?.trim() || 'Route',
    place_ids: Array.isArray(place_ids) ? place_ids : [],
    colour: colour || '#e0b341',
    book: book ?? null,
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// ideas — quick brainstorming captures (Ideen tab): optional short title,
// free text content (light Markdown), optional tag strings, pinned flag.
export function makeIdea({ project_id, title, content, tags, pinned }) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    title: title?.trim() || '',
    content: content ?? '',
    tags: Array.isArray(tags) ? tags : [],
    pinned: !!pinned,
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// relationships — one row per character relationship. The row is stored in ONE
// direction (from = the Elternteil / Mentor / Herr for directional types); the
// counterpart is presented automatically (see src/lib/relationships.js).
// started_book / ended_book are book ids (uuid) from project.settings.books —
// '' must never reach those columns, hence the explicit coercion here and in
// cleanRelationshipPatch below (the generic ''→null guard only covers *_id).
export function makeRelationship({
  project_id,
  from_character_id,
  to_character_id,
  type,
  note,
  started_book,
  ended_book,
  uncertain,
}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    from_character_id: from_character_id || null,
    to_character_id: to_character_id || null,
    type: type || 'freund',
    note: note ?? '',
    started_book: started_book || null,
    ended_book: ended_book || null,
    uncertain: !!uncertain,
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}
// Book columns are uuid but aren't named *_id, so normalise them explicitly.
export function cleanRelationshipPatch(patch = {}) {
  const out = { ...patch }
  for (const k of ['started_book', 'ended_book']) {
    if (k in out && !out[k]) out[k] = null
  }
  return out
}

// timeline_entries — the in-universe CHRONIK. year_offset = whole years
// relative to the START of Book 1 (0 = Beginn Buch 1, negative = before).
// Precision / visibility use ASCII machine values (labels live in lib/chronik).
// event_id links an existing event instead of duplicating it.
export const TIMELINE_PRECISIONS = ['exakt', 'ungefaehr', 'jahrzehnt', 'jahrhundert']
export const TIMELINE_VISIBILITIES = ['oeffentlich', 'verborgen']
const intOrNull = (v) => {
  if (v === '' || v == null) return null
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? n : null
}
const idList = (v) => (Array.isArray(v) ? [...new Set(v.filter(Boolean))] : [])
// Normalise a (partial) timeline entry patch: integers stay integers, '' never
// reaches the event_id uuid column, id lists are de-duplicated arrays, and the
// enumerations only ever hold known values.
export function cleanTimelinePatch(patch = {}) {
  const out = { ...patch }
  if ('year_offset' in out) out.year_offset = intOrNull(out.year_offset) ?? 0
  if ('duration_years' in out) {
    const d = intOrNull(out.duration_years)
    out.duration_years = d == null ? null : Math.max(0, d)
  }
  if ('year_precision' in out && !TIMELINE_PRECISIONS.includes(out.year_precision)) out.year_precision = 'exakt'
  if ('visibility' in out && !TIMELINE_VISIBILITIES.includes(out.visibility)) out.visibility = 'oeffentlich'
  if ('event_id' in out) out.event_id = out.event_id || null
  for (const k of ['related_character_ids', 'related_place_ids', 'related_region_ids']) {
    if (k in out) out[k] = idList(out[k])
  }
  for (const k of ['title', 'description', 'era_label']) {
    if (k in out) out[k] = typeof out[k] === 'string' ? out[k] : ''
  }
  return out
}
export function makeTimelineEntry({ project_id, ...opts } = {}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    title: '',
    description: '',
    year_offset: 0,
    year_precision: 'exakt',
    duration_years: null,
    era_label: '',
    related_character_ids: [],
    related_place_ids: [],
    related_region_ids: [],
    event_id: null,
    visibility: 'oeffentlich',
    ...cleanTimelinePatch(opts),
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// name_pool — a per-project reservoir of names for minor/background characters.
// region_id points at a region card when one matches; region_text keeps the
// imported region name otherwise (e.g. "Porsiran (Hauptstadt)"). Whether a name
// is USED is never stored — it is derived live from the character cards.
export const NAME_POOL_GENDERS = ['männlich', 'weiblich', 'neutral']
export const NAME_POOL_CATEGORIES = [
  'Vorname',
  'Verdienter Name (Titel)',
  'Patronym',
  'Praemali-Patronym (-tam)',
]
// Role tags used by the seed registry; the field stays free-form.
export const NAME_POOL_TAGS = [
  'Wache/Soldat',
  'Priester/Gelehrter',
  'Wirt/Händler',
  'Bauer/Dorfvolk',
  'Kind',
  'Alt',
]
export function makeNamePoolEntry({
  project_id,
  name,
  region_id,
  region_text,
  gender,
  category,
  tags,
  notes,
  hidden,
}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    name: name?.trim() || '',
    region_id: region_id || null,
    region_text: region_text?.trim() || '',
    gender: NAME_POOL_GENDERS.includes(gender) ? gender : 'neutral',
    category: category?.trim() || 'Vorname',
    tags: Array.isArray(tags) ? tags.filter(Boolean) : [],
    notes: notes ?? '',
    hidden: !!hidden,
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// custom_lexicon_entries — user additions to the Praemali base lexicon.
// payload mirrors the base lexicon entry shape for its entry_type; `override`
// entries shadow a base root by payload.root. project_id null = all projects.
export function makeCustomLexiconEntry({ project_id = null, entry_type, payload }) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    entry_type,
    payload: payload ?? {},
    created_at: nowIso(),
    updated_at: nowIso(),
    deleted_at: null,
  }
}

// saved_phrases — sentences saved from the Praemali builder, entered manually,
// or paste-imported. `translation` = EN meaning, `translation_de` = DE meaning;
// `unresolved` stores the validation pass's unknown tokens (flags persist until
// re-validation clears them).
export function makeSavedPhrase({
  project_id = null,
  register,
  praemali,
  gloss,
  translation,
  translation_de,
  tags,
  unresolved,
}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    register: register || 'common',
    praemali: praemali || '',
    gloss: gloss || '',
    translation: translation || '',
    translation_de: translation_de || '',
    tags: Array.isArray(tags) ? tags : [],
    unresolved: Array.isArray(unresolved) ? unresolved : [],
    created_at: nowIso(),
    updated_at: nowIso(),
    deleted_at: null,
  }
}

// characters — id, project_id, name, name_final, role, origin,
//              language_name, status, card, updated_at
export function makeCharacter({ project_id, name }) {
  return {
    id: newId(),
    project_id,
    name: name?.trim() || 'Namenlos',
    name_final: false,
    role: '',
    origin: '',
    origin_region_id: null,
    language_name: '',
    status: '',
    card: {},
    updated_at: nowIso(),
  }
}

// places — id, project_id, name, name_final, region, place_type,
//          language_name, coords, card, updated_at
export function makePlace({ project_id, name }) {
  return {
    id: newId(),
    project_id,
    name: name?.trim() || 'Unbenannter Ort',
    name_final: false,
    region: '',
    region_id: null,
    place_type: '',
    language_name: '',
    coords: null, // 3D position, set in Phase 3
    card: {},
    updated_at: nowIso(),
  }
}

// character_locations — id, project_id, character_id, chapter_id, place_id,
//                       end_place_id
// Timeline backbone. Meaning of a row:
//   character_id set, place_id null  -> character present, location unset
//   character_id set, place_id set   -> character present, STARTS at place
//   character_id null, place_id set  -> place present in chapter (no character)
// end_place_id (optional) = where the character ENDS the chapter; null means
// they did not move. Legacy rows (no end) keep their single place as the start.
// presence = 'anwesend' (on stage) | 'erwaehnt' (only mentioned — never has a
// place). Rows from before the column existed read as 'anwesend'.
export function makeCharacterLocation({ project_id, character_id, chapter_id, place_id, end_place_id, presence }) {
  const mentioned = presence === 'erwaehnt'
  return {
    id: newId(),
    project_id,
    character_id: character_id ?? null,
    chapter_id,
    place_id: mentioned ? null : place_id ?? null,
    end_place_id: mentioned ? null : end_place_id ?? null,
    presence: mentioned ? 'erwaehnt' : 'anwesend',
  }
}

// events — id, project_id, user_id, title, place_id, book, story_order,
//          card (jsonb: description, involved_character_ids[], chapter_ids[], notes)
export function makeEvent({ project_id, title }) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    title: title?.trim() || 'Neues Ereignis',
    place_id: null,
    book: null,
    story_order: 0,
    card: {
      description: '',
      involved_character_ids: [],
      chapter_ids: [],
      notes: '',
    },
    updated_at: nowIso(),
  }
}

// lexicon — the per-project Praemali-WÖRTERBUCH (see 0020_lexicon_seed_import.sql).
// Every row carries the FULL field set (a batch upsert of rows with differing
// keys would null the missing NOT NULL columns). Provenance fields are filled
// by the seed import; entries made in the app leave them null.
export const LEXICON_PROVENANCE_FIELDS = [
  'seed_file', 'seed_version', 'seed_key', 'seed_hash', 'import_hash', 'imported_at', 'app_edited_at',
]
const LEXICON_KINDS = ['root', 'compound', 'term', 'function', 'phrase']
const LEXICON_FORM_KEYS = ['template', 'pos', 'form', 'meaning', 'register', 'note']
export function cleanLexiconPatch(patch = {}) {
  const out = { ...patch }
  for (const k of ['root', 'headword', 'gloss', 'gloss_de', 'domain', 'source', 'notes', 'anchor_name']) {
    if (k in out) out[k] = out[k] == null ? '' : String(out[k])
  }
  if ('kind' in out && !LEXICON_KINDS.includes(out.kind)) out.kind = 'root'
  if ('forms' in out) {
    out.forms = (Array.isArray(out.forms) ? out.forms : []).map((f) => {
      const o = {}
      for (const k of LEXICON_FORM_KEYS) if (f?.[k] != null && String(f[k]) !== '') o[k] = String(f[k])
      return o
    })
  }
  if ('name_links' in out) {
    out.name_links = (Array.isArray(out.name_links) ? out.name_links : [])
      .map((s) => String(s ?? '').trim())
      .filter(Boolean)
  }
  for (const k of LEXICON_PROVENANCE_FIELDS) {
    if (k in out && (out[k] === '' || out[k] === undefined)) out[k] = null
  }
  if ('seed_version' in out && out.seed_version != null) out.seed_version = String(out.seed_version)
  return out
}
export function makeLexiconEntry({ project_id, ...opts } = {}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    kind: 'root',
    root: '',
    headword: '',
    gloss: '',
    gloss_de: '',
    domain: '',
    source: '',
    forms: [],
    notes: '',
    name_links: [],
    anchor_name: '',
    seed_file: null,
    seed_version: null,
    seed_key: null,
    seed_hash: null,
    import_hash: null,
    imported_at: null,
    app_edited_at: null,
    ...cleanLexiconPatch(opts),
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// seed_imports — the import log (one row per confirmed seed import).
export function makeSeedImport({ project_id, target = '', seed_file = '', seed_version = '', counts = {} } = {}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    target,
    seed_file,
    seed_version: String(seed_version ?? ''),
    counts: counts && typeof counts === 'object' ? counts : {},
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// ---- Wissen + Sternbilder (see 0022_wissen_sternbilder.sql) -----------------
// Seed provenance (seed_file … app_edited_at) is shared with the lexicon.
const provenanceDefaults = () => Object.fromEntries(LEXICON_PROVENANCE_FIELDS.map((k) => [k, null]))
const txt = (v) => (v == null ? '' : String(v))
const numOr = (v, d) => (v === null || v === '' || !Number.isFinite(+v) ? d : +v)

export function cleanLoreDocPatch(patch = {}) {
  const out = { ...patch }
  for (const k of ['slug', 'title', 'category', 'body', 'source', 'source_version']) if (k in out) out[k] = txt(out[k])
  if ('sort_order' in out) out.sort_order = Math.round(numOr(out.sort_order, 0))
  return out
}
export function makeLoreDoc({ project_id, ...opts } = {}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    slug: '',
    title: 'Neues Dokument',
    category: '',
    body: '',
    source: '',
    source_version: '',
    sort_order: 0,
    ...provenanceDefaults(),
    ...cleanLoreDocPatch(opts),
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

export function cleanConstellationPatch(patch = {}) {
  const out = { ...patch }
  for (const k of ['god_name', 'element_en', 'element_de', 'pair_partner', 'root', 'colour']) if (k in out) out[k] = txt(out[k])
  if ('stars' in out) {
    out.stars = (Array.isArray(out.stars) ? out.stars : []).map((s) => ({
      gap: numOr(s?.gap, 0),
      height: numOr(s?.height, 0),
      letter: txt(s?.letter).toUpperCase(),
    }))
  }
  if ('sky_anchor' in out) out.sky_anchor = { x: numOr(out.sky_anchor?.x, 0), y: numOr(out.sky_anchor?.y, 0) }
  if ('sort_order' in out) out.sort_order = Math.round(numOr(out.sort_order, 0))
  return out
}
export function makeConstellation({ project_id, ...opts } = {}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    god_name: '',
    character_id: null,
    element_en: '',
    element_de: '',
    pair_partner: '',
    root: '',
    colour: '#ffffff',
    stars: [],
    sky_anchor: { x: 0, y: 0 },
    sort_order: 0,
    ...provenanceDefaults(),
    ...cleanConstellationPatch(opts),
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

// Brightness is made legal (never the anchor band, never above 0.90) by the
// shared scale in src/lib/sky/brightness.js before it gets here.
export function cleanSkyStarPatch(patch = {}) {
  const out = { ...patch }
  for (const k of ['x', 'y', 'brightness']) if (k in out) out[k] = numOr(out[k], 0)
  if ('name' in out) out.name = txt(out.name)
  if ('notes' in out) out.notes = txt(out.notes)
  if ('origin' in out) out.origin = out.origin === 'seed' ? 'seed' : 'user'
  if ('character_ids' in out) {
    out.character_ids = [...new Set((Array.isArray(out.character_ids) ? out.character_ids : []).filter(Boolean).map(String))]
  }
  return out
}
export function makeSkyStar({ project_id, ...opts } = {}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    x: 0,
    y: 0,
    brightness: 0.25,
    name: '',
    character_ids: [],
    notes: '',
    origin: 'user',
    ...provenanceDefaults(),
    ...cleanSkyStarPatch(opts),
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}

export function cleanSkyChartPatch(patch = {}) {
  const out = { ...patch }
  for (const k of ['width', 'height']) if (k in out) out[k] = numOr(out[k], 0)
  if ('note' in out) out.note = txt(out.note)
  if ('code_rules' in out) out.code_rules = out.code_rules && typeof out.code_rules === 'object' ? out.code_rules : {}
  return out
}
export function makeSkyChart({ project_id, ...opts } = {}) {
  return {
    id: newId(),
    user_id: LOCAL_USER_ID,
    project_id,
    width: 538.29,
    height: 380.61,
    note: '',
    code_rules: {},
    ...provenanceDefaults(),
    ...cleanSkyChartPatch(opts),
    created_at: nowIso(),
    updated_at: nowIso(),
  }
}
