// Praemali-WÖRTERBUCH — pure helpers for the per-project `lexicon` table:
// row normalisation, the seed adapter for seed/ilema/ilema-lexikon.json, form
// templates (German labels + order), search, root collisions, name links.
// Dictionary CONTENT stays English as in the sources; labels are German.

export const KINDS = ['root', 'compound', 'term', 'function', 'phrase']
export const KIND_LABELS = {
  root: 'Wurzel',
  compound: 'Kompositum',
  term: 'Begriff',
  function: 'Funktionswort',
  phrase: 'Phrase',
}
export const REGISTER_LABELS = { sacred: 'sakral', common: 'gemein' }

// Form templates in display order. `match` lists the template names the
// sources use; everything else (negated forms, unnamed forms) is "sonstige".
export const TEMPLATES = [
  { id: 'simple', label: 'Grundnomen', match: ['Simple noun'] },
  { id: 'agent', label: 'Täter', match: ['Agent'] },
  { id: 'abstract', label: 'Abstraktum', match: ['Abstract'] },
  { id: 'place', label: 'Ort/Werkzeug', match: ['Place', 'Place/Tool', 'Tool'] },
  { id: 'adjective', label: 'Adjektiv', match: ['Adjective'] },
  { id: 'perfective', label: 'Perfektiv', match: ['Perfective'] },
  { id: 'imperfective', label: 'Imperfektiv', match: ['Imperfective'] },
  { id: 'causative', label: 'Kausativ', match: ['Causative'] },
  { id: 'intensive', label: 'Intensiv', match: ['Intensive'] },
  { id: 'reciprocal', label: 'Reziprok', match: ['Reciprocal'] },
  { id: 'plural', label: 'Plural', match: ['Plural'] },
  { id: 'other', label: 'sonstige', match: [] },
]
const TEMPLATE_BY_NAME = new Map()
for (const t of TEMPLATES) for (const m of t.match) TEMPLATE_BY_NAME.set(m.toLowerCase(), t)
const OTHER = TEMPLATES[TEMPLATES.length - 1]
// Source template names offered when editing a form (English, as stored).
export const TEMPLATE_NAMES = [
  'Simple noun', 'Agent', 'Abstract', 'Place', 'Adjective', 'Perfective', 'Imperfective',
  'Causative', 'Intensive', 'Reciprocal', 'Plural', 'Negated noun', 'Negated adj.', 'Negated agent',
]

export function templateOf(name) {
  if (!name) return OTHER
  return TEMPLATE_BY_NAME.get(String(name).toLowerCase()) || OTHER
}

// German label for a stored template name; unknown names (e.g. "Negated noun")
// are shown as written.
export function templateLabel(name) {
  const t = templateOf(name)
  return t === OTHER ? name || '' : t.label
}

// --- roots ----------------------------------------------------------------------

const DIGRAPHS = ['sh', 'kh', 'ch', 'th', 'gh', 'zh']

// The consonants of a root string: "N-K-T" → ['n','k','t'], "sh-m-n" → ['sh','m','n'].
export function rootConsonants(root) {
  return String(root || '')
    .toLowerCase()
    .split(/[-\s.·]+/)
    .map((c) => c.trim())
    .filter(Boolean)
}

// Comparable key for a root, separator-free: "N-K-T" → "nkt", "SH-M-N" → "shmn".
export const rootKey = (root) => rootConsonants(root).join('')

// Normalise what the author typed into a root: "nkt" → "N-K-T",
// "sh m n" → "SH-M-N", "Sh-M-N" → "SH-M-N". Separator-free input is split into
// single letters, keeping the digraphs (sh, kh, …) together.
export function normalizeRoot(input) {
  const s = String(input || '').trim().toLowerCase()
  if (!s) return ''
  let parts
  if (/[-\s.·]/.test(s)) {
    parts = rootConsonants(s)
  } else {
    parts = []
    for (let i = 0; i < s.length; ) {
      const two = s.slice(i, i + 2)
      if (DIGRAPHS.includes(two)) {
        parts.push(two)
        i += 2
      } else {
        parts.push(s[i])
        i += 1
      }
    }
  }
  return parts.map((p) => p.toUpperCase()).join('-')
}

// Recognise a form's template from its shape when the source names none.
// Verified against every source-labelled form of the seed (all agree).
const SHAPES = [
  ['Simple noun', (a, b, c) => `${a}o${b}${c}`],
  ['Agent', (a, b, c) => `${a}a${b}${c}un`],
  ['Abstract', (a, b, c) => `${a}u${b}aa?${c}`],
  ['Place', (a, b, c) => `${a}a${b}${c}al`],
  ['Adjective', (a, b, c) => `${a}a${b}${c}i`],
  ['Perfective', (a, b, c) => `${a}a${b}a${c}`],
  ['Imperfective', (a, b, c) => `${a}a${b}i${c}`],
  ['Causative', (a, b, c) => `ta${a}a${b}a${c}`],
  ['Intensive', (a, b, c) => `${a}a${b}${b}a${c}`],
  ['Plural', (a, b, c) => `${a}i${b}a${c}`],
]
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function inferTemplate(root, form) {
  const cs = rootConsonants(root)
  if (cs.length !== 3 || !form) return null
  const [a, b, c] = cs.map(esc)
  const word = String(form).toLowerCase()
  const hits = SHAPES.filter(([, shape]) => new RegExp(`^${shape(a, b, c)}$`).test(word))
  return hits.length === 1 ? hits[0][0] : null
}

// Forms grouped in template order: [{ template, label, forms: [{ form, index, inferred }] }].
// A form without a template whose shape is recognised is placed under that
// template and flagged `inferred` (the stored data is not changed).
export function groupForms(entry) {
  const groups = new Map(TEMPLATES.map((t) => [t.id, []]))
  ;(entry?.forms || []).forEach((f, index) => {
    let t = templateOf(f.template)
    let inferred = null
    if (!f.template) {
      inferred = inferTemplate(entry.root, f.form)
      if (inferred) t = templateOf(inferred)
    }
    groups.get(t.id).push({ ...f, index, inferred })
  })
  return TEMPLATES.map((t) => ({ template: t, label: t.label, forms: groups.get(t.id) })).filter(
    (g) => g.forms.length,
  )
}

// --- row normalisation ----------------------------------------------------------

const FORM_KEYS = ['template', 'pos', 'form', 'meaning', 'register', 'note']
const str = (v) => (v == null ? '' : String(v))

export function cleanForm(f) {
  const out = {}
  for (const k of FORM_KEYS) {
    const v = str(f?.[k])
    if (v) out[k] = v
  }
  return out
}
export const cleanForms = (forms) =>
  (Array.isArray(forms) ? forms : []).map(cleanForm).filter((f) => Object.keys(f).length)
const cleanList = (list) =>
  (Array.isArray(list) ? list : []).map((s) => str(s).trim()).filter(Boolean)

// The CONTENT of an entry — what the seed provides and the author edits. Used
// for the import hashes, so it must read the same from a seed-mapped object,
// a local row and a row that went through Postgres (null ↔ '', key order).
export function lexiconContent(row) {
  return {
    kind: KINDS.includes(row?.kind) ? row.kind : 'root',
    root: str(row?.root),
    headword: str(row?.headword),
    gloss: str(row?.gloss),
    gloss_de: str(row?.gloss_de),
    domain: str(row?.domain),
    source: str(row?.source),
    forms: cleanForms(row?.forms),
    notes: str(row?.notes),
    name_links: cleanList(row?.name_links),
    anchor_name: str(row?.anchor_name),
  }
}

export const LEXICON_FIELDS = [
  ['kind', 'Art'],
  ['root', 'Wurzel'],
  ['headword', 'Stichwort'],
  ['gloss', 'Bedeutung (EN)'],
  ['gloss_de', 'Bedeutung (DE)'],
  ['domain', 'Bereich'],
  ['source', 'Quelle'],
  ['forms', 'Formen'],
  ['notes', 'Notizen'],
  ['name_links', 'Namen'],
  ['anchor_name', 'Ankername'],
]

// --- seed adapter ---------------------------------------------------------------

export const LEXICON_SEED = {
  id: 'lexicon',
  file: 'ilema-lexikon.json',
  label: 'Praemali-Wörterbuch',
  table: 'lexicon',
  records: (json) => (Array.isArray(json?.entries) ? json.entries : []),
  version: (json) => json?.version ?? '',
  key: (rec) => rec.id,
  toRow: (rec) => lexiconContent(rec),
  content: (row) => lexiconContent(row),
  fields: LEXICON_FIELDS,
  describe: (r) => {
    const head = r.headword || r.root || '—'
    const extra = r.kind === 'root' && r.root ? ` (${r.root})` : ''
    return `${head}${extra} — ${r.gloss || ''}`.trim()
  },
  // A hand-made root with the same consonants is the same entry.
  matchUnlinked: (rec, rows) => {
    if (rec.kind !== 'root' || !rec.root) return null
    const k = rootKey(rec.root)
    return rows.find((r) => r.kind === 'root' && rootKey(r.root) === k) || null
  },
}

// --- collisions -----------------------------------------------------------------

// Existing ROOT entries with the same consonants (excluding `exceptId`).
export function rootCollisions(entries, root, exceptId = null) {
  const k = rootKey(root)
  if (!k) return []
  return entries.filter((e) => e.kind === 'root' && e.id !== exceptId && rootKey(e.root) === k)
}

// --- phrases --------------------------------------------------------------------

// A phrase keeps its interlinear glossing in notes as "Glossierung: …".
export function phraseParts(entry) {
  const notes = str(entry?.notes)
  const m = notes.match(/^\s*Glossierung:\s*([\s\S]*)$/i)
  return {
    phrase: str(entry?.headword),
    glossing: m ? m[1].trim() : '',
    translation: str(entry?.gloss),
    extraNotes: m ? '' : notes,
  }
}

// --- function words ---------------------------------------------------------------

const FUNCTION_CATEGORY_LABELS = {
  conjunction: 'Konjunktionen',
  'conjunction/temporal': 'Konjunktionen (zeitlich)',
  copula: 'Kopula',
  demonstrative: 'Demonstrativa',
  interrogative: 'Fragewörter',
  modal: 'Modalwörter',
  number: 'Zahlwörter',
  particle: 'Partikeln',
  'preposition (acc)': 'Präpositionen (Akkusativ)',
  'preposition (loc)': 'Präpositionen (Lokativ)',
  temporal: 'Zeitwörter',
}
export function functionCategoryLabel(domain) {
  return FUNCTION_CATEGORY_LABELS[str(domain).toLowerCase()] || domain || 'ohne Kategorie'
}

// Entries of one kind grouped by domain, groups sorted by German label, entries
// by headword: [{ domain, label, entries }].
export function groupByDomain(entries, kind, labelOf = (d) => d || 'ohne Bereich') {
  const groups = new Map()
  for (const e of entries) {
    if (e.kind !== kind) continue
    const d = str(e.domain)
    if (!groups.has(d)) groups.set(d, [])
    groups.get(d).push(e)
  }
  return [...groups.entries()]
    .map(([domain, list]) => ({
      domain,
      label: labelOf(domain),
      entries: list.sort((a, b) => str(a.headword).localeCompare(str(b.headword), 'de')),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'de'))
}

// --- filters --------------------------------------------------------------------

export function filterOptions(entries) {
  const domains = new Set()
  const sources = new Set()
  for (const e of entries) {
    if (e.domain) domains.add(e.domain)
    if (e.source) sources.add(e.source)
  }
  const sort = (s) => [...s].sort((a, b) => a.localeCompare(b, 'de'))
  return { domains: sort(domains), sources: sort(sources) }
}

// filters: { kind, domain, source, register } ('' = any)
export function matchesFilters(entry, filters = {}) {
  if (filters.kind && entry.kind !== filters.kind) return false
  if (filters.domain && entry.domain !== filters.domain) return false
  if (filters.source && entry.source !== filters.source) return false
  if (filters.register && !(entry.forms || []).some((f) => f.register === filters.register)) return false
  return true
}

// --- search -----------------------------------------------------------------------

const lower = (s) => str(s).toLowerCase()
// 3 = one of the meaning's comma/slash-separated senses IS the query ("light"
// in "light, illumination"); 2 = starts a word; 1 = inside a word; 0 = no.
function wordHit(hay, q) {
  const i = hay.indexOf(q)
  if (i === -1) return 0
  const senses = hay.split(/[,;/]|\(|\)/).map((x) => x.trim())
  if (senses.includes(q)) return 3
  const before = i === 0 || /[^a-zäöüß]/.test(hay[i - 1])
  return before ? 2 : 1
}

// Search every entry at once: headwords, all forms, roots ("nkt", "N-K-T",
// "n k t"), English (and German) meanings, optionally notes.
// Returns [{ entry, score, hits: [{ type, form?, meaning?, register?, text }] }],
// best first. `hits` names WHAT matched, so the list can show the matching
// form and its meaning instead of just the root.
export function searchLexicon(entries, query, { notes = false, filters = {}, limitHits = 4 } = {}) {
  const raw = str(query).trim()
  if (!raw) return []
  const q = raw.toLowerCase()
  const qRoot = rootKey(q.includes('-') || /\s/.test(q) ? q : normalizeRoot(q))
  const looksLikeRoot = /^[a-z]+([-\s.][a-z]+){1,3}$/i.test(raw) || /^[a-z]{2,6}$/i.test(raw)
  const results = []
  for (const entry of entries) {
    if (!matchesFilters(entry, filters)) continue
    let score = 0
    const hits = []
    const head = lower(entry.headword)
    // Root
    if (entry.root && looksLikeRoot && rootKey(entry.root) === qRoot) {
      score = Math.max(score, 90)
      hits.push({ type: 'root', text: entry.root })
    }
    // Headword
    if (head === q) score = Math.max(score, 100)
    else if (head.startsWith(q)) score = Math.max(score, 70)
    else if (head.includes(q)) score = Math.max(score, 50)
    // Forms
    for (const f of entry.forms || []) {
      if (filters.register && f.register !== filters.register) continue
      const form = lower(f.form)
      const meaningHit = Math.max(wordHit(lower(f.meaning), q), wordHit(lower(f.note), q) ? 1 : 0)
      let s = 0
      let type = null
      if (form === q) {
        s = 95
        type = 'form'
      } else if (form.startsWith(q)) {
        s = 65
        type = 'form'
      } else if (form.includes(q)) {
        s = 45
        type = 'form'
      } else if (meaningHit) {
        s = meaningHit === 3 ? 80 : meaningHit === 2 ? 40 : 25
        type = 'meaning'
      }
      if (s) {
        score = Math.max(score, s)
        hits.push({ type, form: f.form, meaning: f.meaning, register: f.register, template: f.template, s })
      }
    }
    // Entry meaning
    const g = Math.max(wordHit(lower(entry.gloss), q), wordHit(lower(entry.gloss_de), q))
    if (g) {
      score = Math.max(score, g === 3 ? 82 : g === 2 ? 42 : 27)
      hits.push({ type: 'gloss', text: entry.gloss_de && wordHit(lower(entry.gloss_de), q) ? entry.gloss_de : entry.gloss })
    }
    if (lower(entry.anchor_name).includes(q) || (entry.name_links || []).some((n) => lower(n).includes(q))) {
      score = Math.max(score, 35)
      hits.push({ type: 'name', text: [entry.anchor_name, ...(entry.name_links || [])].filter((n) => lower(n).includes(q))[0] })
    }
    if (notes && lower(entry.notes).includes(q)) {
      score = Math.max(score, 15)
      hits.push({ type: 'notes', text: noteSnippet(entry.notes, q) })
    }
    if (!score) continue
    const formHits = hits.filter((h) => h.type === 'form' || h.type === 'meaning').sort((a, b) => b.s - a.s)
    const other = hits.filter((h) => h.type !== 'form' && h.type !== 'meaning')
    results.push({ entry, score, hits: [...other, ...formHits.slice(0, limitHits)], moreForms: Math.max(0, formHits.length - limitHits) })
  }
  return results.sort(
    (a, b) => b.score - a.score || str(a.entry.headword).localeCompare(str(b.entry.headword), 'de'),
  )
}

function noteSnippet(notes, q) {
  const text = str(notes).replace(/[*_`#>]/g, '').replace(/\s+/g, ' ')
  const i = text.toLowerCase().indexOf(q)
  if (i === -1) return text.slice(0, 80)
  const from = Math.max(0, i - 30)
  return `${from > 0 ? '… ' : ''}${text.slice(from, i + q.length + 40)}${i + q.length + 40 < text.length ? ' …' : ''}`
}

// Global Suche: compact results for the search view.
export function searchLexiconBrief(entries, query, max = 12) {
  return searchLexicon(entries, query, { limitHits: 1 })
    .slice(0, max)
    .map(({ entry, hits }) => {
      const h = hits.find((x) => x.type === 'form' || x.type === 'meaning')
      return {
        id: entry.id,
        kind: entry.kind,
        headword: entry.headword || entry.root,
        root: entry.root,
        gloss: entry.gloss,
        form: h?.form || null,
        meaning: h?.meaning || null,
      }
    })
}

// --- name links -------------------------------------------------------------------

// Resolve name_links against the project's cards (name or alias, case-insensitive):
// [{ name, kind: 'character'|'place'|'region'|null, id }].
export function resolveNameLinks(names, { characters = [], places = [], regions = [] } = {}) {
  const index = new Map()
  const add = (name, kind, id) => {
    const k = lower(name).trim()
    if (k && !index.has(k)) index.set(k, { kind, id })
  }
  const aliases = (c) => (Array.isArray(c?.card?.aliases) ? c.card.aliases : [])
  for (const c of characters) add(c.name, 'character', c.id)
  for (const p of places) add(p.name, 'place', p.id)
  for (const r of regions) add(r.name, 'region', r.id)
  for (const c of characters) for (const a of aliases(c)) add(a, 'character', c.id)
  for (const p of places) for (const a of aliases(p)) add(a, 'place', p.id)
  return cleanList(names).map((name) => {
    const hit = index.get(name.toLowerCase())
    return { name, kind: hit?.kind || null, id: hit?.id || null }
  })
}
