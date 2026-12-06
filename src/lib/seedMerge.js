// Seed MERGE — the second mode of the seed import (the first, seedImport.js,
// owns its rows outright). A merge seed feeds records the AUTHOR already owns
// (cards, regions, chapters), so the rules are stricter. Pure (no I/O).
//
//   Matching   by provenance key first, else by name OR alias, case-insensitive.
//              Exactly one match → merge into it; none → new record; several →
//              Konflikt (the author picks the target or skips).
//   Fields     FILL ONLY EMPTY FIELDS. Per field the import remembers a hash of
//              what it wrote (seed_meta[file].fields), so a re-import can update
//              a value the import wrote (seed changed, author did not touch it),
//              never touches a value the author wrote, and asks (Konflikt) when
//              the author edited an imported value AND the seed changed too.
//              A field the author emptied after an import stays empty.
//   Lists      (aliases) are merged as a union — never removed. A value the
//              import added and the author later removed is not added again.
//   Blocks     long seed text goes into notes as ONE marked block, e.g.
//                [Aus dem Ortsregister:]
//                …
//                [Ende Ortsregister]
//              Re-imports update the block in place; the author's notes around
//              it are never touched. A block the author deleted stays deleted.
//   Rule a     a record whose computed values are unchanged since the last
//              import is skipped. Records gone from the seed are only listed.
//
// Field spec: { path, label, value, mode: 'fill'|'union'|'block', block?, show? }
// `path` is 'column' or 'card.key'.
import { hashValue } from './seedImport.js'

export const isEmptyValue = (v) =>
  v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0)

export function getPath(row, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), row)
}
export function setPath(row, path, value) {
  const [head, ...rest] = path.split('.')
  if (!rest.length) return { ...row, [head]: value }
  const inner = row?.[head] && typeof row[head] === 'object' ? row[head] : {}
  return { ...row, [head]: setPath(inner, rest.join('.'), value) }
}

const norm = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase()

// --- marked notes blocks --------------------------------------------------------

export function makeBlock(title, endTitle) {
  return { start: `[${title}]`, end: `[Ende ${endTitle}]` }
}

// Locate a block (line based). Returns { from, to, inner } with from/to as line
// indexes of the start/end marker lines, or null.
export function findBlock(text, block) {
  const lines = String(text ?? '').split('\n')
  const from = lines.findIndex((l) => l.trim() === block.start)
  if (from === -1) return null
  let to = lines.findIndex((l, i) => i > from && l.trim() === block.end)
  if (to === -1) to = lines.length // unterminated: runs to the end
  return { from, to, inner: lines.slice(from + 1, to).join('\n').trim() }
}

// Insert or replace the block's content; everything outside it stays as it is.
export function upsertBlock(text, block, content) {
  const src = String(text ?? '')
  const found = findBlock(src, block)
  const body = [block.start, content.trim(), block.end]
  if (!found) {
    const base = src.replace(/\s+$/, '')
    return (base ? `${base}\n\n` : '') + body.join('\n')
  }
  const lines = src.split('\n')
  return [...lines.slice(0, found.from), ...body, ...lines.slice(found.to + 1)].join('\n')
}

// --- one field ------------------------------------------------------------------

// → { path, label, mode, action, mine, value, adds? }
// action: 'fill' (empty → value) | 'update' (import's own value, seed changed) |
//         'unchanged' | 'keep' (the author's value stays) | 'conflict' | 'none'
export function planField(row, spec, meta) {
  const last = meta?.fields?.[spec.path]
  const base = { path: spec.path, label: spec.label, mode: spec.mode, value: spec.value, show: spec.show }
  if (spec.mode === 'union') {
    const cur = Array.isArray(getPath(row, spec.path)) ? getPath(row, spec.path) : []
    const have = new Set(cur.map(norm))
    const removed = new Set((meta?.added?.[spec.path] || []).map(norm)) // added before, removed by the author
    const own = new Set((spec.exclude || []).map(norm))
    const adds = []
    for (const v of spec.value || []) {
      const k = norm(v)
      if (!k || have.has(k) || removed.has(k) || own.has(k) || adds.some((a) => norm(a) === k)) continue
      adds.push(v)
    }
    return { ...base, mine: cur, adds, action: adds.length ? 'fill' : 'unchanged' }
  }
  if (spec.mode === 'block') {
    const cur = String(getPath(row, spec.path) ?? '')
    if (isEmptyValue(spec.value)) return { ...base, mine: cur, action: 'none' }
    const found = findBlock(cur, spec.block)
    if (!found) return { ...base, mine: '', action: last ? 'keep' : 'fill' }
    const mineBlock = found.inner
    if (mineBlock === spec.value.trim()) return { ...base, mine: mineBlock, action: 'unchanged' }
    if (last && hashValue(mineBlock) === last) return { ...base, mine: mineBlock, action: 'update' }
    if (last && hashValue(spec.value.trim()) === last) return { ...base, mine: mineBlock, action: 'keep' }
    return { ...base, mine: mineBlock, action: 'conflict' }
  }
  // fill
  const cur = getPath(row, spec.path)
  if (isEmptyValue(spec.value)) return { ...base, mine: cur, action: 'none' }
  if (isEmptyValue(cur)) return { ...base, mine: cur, action: last ? 'keep' : 'fill' }
  if (hashValue(cur) === hashValue(spec.value)) return { ...base, mine: cur, action: 'unchanged' }
  if (last && hashValue(cur) === last) return { ...base, mine: cur, action: 'update' }
  if (last && hashValue(spec.value) !== last) return { ...base, mine: cur, action: 'conflict' }
  return { ...base, mine: cur, action: 'keep' }
}

// --- records --------------------------------------------------------------------

// adapter: { section, file, metaPath, key(rec), names(rec), rowNames(row),
//            fields(rec, row|null) → spec[], label(rec) }
// rows: existing rows of the target. Returns items:
//   { key, rec, status: 'neu'|'ergaenzt'|'unveraendert'|'konflikt', kind?,
//     row?, candidates?, fields, seedHash }
export function planRecords(adapter, records, rows, { targets = {}, newId } = {}) {
  const metaOf = (row) => getPath(row, adapter.metaPath)?.[adapter.file] || null
  const byKey = new Map()
  for (const r of rows) {
    const m = metaOf(r)
    if (m?.key != null && !byKey.has(m.key)) byKey.set(m.key, r)
  }
  const items = []
  const seen = new Set()
  for (const rec of records) {
    const key = String(adapter.key(rec))
    if (seen.has(key)) continue
    seen.add(key)
    let row = byKey.get(key) || null
    let candidates = []
    if (!row) {
      const names = new Set(adapter.names(rec).map(norm).filter(Boolean))
      candidates = rows.filter((r) => adapter.rowNames(r).some((n) => names.has(norm(n))))
      // A card already fed by ANOTHER record of this file is not merged into
      // silently: it becomes a Konflikt the author decides.
      const owned = candidates.length === 1 && metaOf(candidates[0])?.key != null
      if (candidates.length === 1 && !owned) row = candidates[0]
      if (owned) {
        const pick = targets[key]
        if (pick !== candidates[0].id) {
          items.push({ key, rec, status: 'konflikt', kind: 'match', candidates, fields: [], owned: true, skipped: pick === 'skip' })
          continue
        }
        row = candidates[0]
      }
    }
    if (!row && candidates.length > 1) {
      const pick = targets[key]
      const chosen = pick && pick !== 'skip' ? candidates.find((c) => c.id === pick) : null
      if (!chosen) {
        items.push({ key, rec, status: 'konflikt', kind: 'match', candidates, fields: [], skipped: pick === 'skip' })
        continue
      }
      row = chosen
    }
    if (!row) {
      const specs = adapter.fields(rec, null)
      const fields = specs
        .filter((s) => !isEmptyValue(s.value))
        .map((s) => ({ path: s.path, label: s.label, mode: s.mode, value: s.value, block: s.block, show: s.show, action: 'fill', adds: s.mode === 'union' ? s.value : undefined }))
      items.push({ key, rec, status: 'neu', id: newId ? newId(adapter.section, key) : undefined, fields, seedHash: hashValue(specs.map((s) => [s.path, s.value])) })
      continue
    }
    const specs = adapter.fields(rec, row)
    const seedHash = hashValue(specs.map((s) => [s.path, s.value]))
    // Provenance counts only when it is THIS record's (same key).
    const meta = metaOf(row)?.key === key ? metaOf(row) : null
    const fields = specs.map((s) => ({ ...planField(row, s, meta), block: s.block }))
    const picked = candidates.length > 1
    if (meta?.seed_hash === seedHash && !picked) {
      items.push({ key, rec, status: 'unveraendert', row, fields: fields.map((f) => ({ ...f, action: f.action === 'keep' ? 'keep' : 'unchanged' })), seedHash, ruleA: true })
      continue
    }
    const status = fields.some((f) => f.action === 'conflict')
      ? 'konflikt'
      : fields.some((f) => f.action === 'fill' || f.action === 'update')
        ? 'ergaenzt'
        : 'unveraendert'
    items.push({ key, rec, status, kind: status === 'konflikt' ? 'field' : undefined, row, candidates: picked ? candidates : undefined, fields, seedHash })
  }
  return items
}

// Rows that carry this file's provenance but whose key is gone from the seed.
export function missingFromSeed(adapter, records, rows) {
  const keys = new Set(records.map((r) => String(adapter.key(r))))
  return rows.filter((r) => {
    const m = getPath(r, adapter.metaPath)?.[adapter.file]
    return m?.key != null && !keys.has(String(m.key))
  })
}

export function countItems(items) {
  const c = { neu: 0, ergaenzt: 0, unveraendert: 0, konflikt: 0 }
  for (const it of items) c[it.status] = (c[it.status] || 0) + 1
  return c
}

// --- writes -----------------------------------------------------------------------

// The new provenance entry for one item, given which fields get written.
function metaEntry(adapter, item, chosen, version, now) {
  const prev = item.row ? getPath(item.row, adapter.metaPath)?.[adapter.file] : null
  const old = prev?.key === item.key ? prev : {}
  const fields = { ...(old.fields || {}) }
  const added = { ...(old.added || {}) }
  for (const f of item.fields) {
    const write = chosen(f)
    if (f.mode === 'union') {
      if (f.adds?.length) added[f.path] = [...new Set([...(added[f.path] || []), ...f.adds.map(norm)])]
      continue
    }
    if (write) fields[f.path] = hashValue(f.mode === 'block' ? String(f.value).trim() : f.value)
    else if (f.action === 'conflict') fields[f.path] = hashValue(f.mode === 'block' ? String(f.value).trim() : f.value) // "keep mine": don't ask again for this seed
  }
  return { key: item.key, version: String(version ?? ''), seed_hash: item.seedHash, imported_at: now, fields, added }
}

// fieldChoices: { "<key>|<path>": 'mine' | 'new' } for field conflicts (default mine).
// Returns { creates: [content], updates: [{ id, ops, meta: { path, file, entry } }] }.
export function buildRecordWrites(adapter, items, { fieldChoices = {}, version, now = new Date().toISOString(), create } = {}) {
  const creates = []
  const updates = []
  for (const it of items) {
    if (it.status === 'neu') {
      const entry = metaEntry(adapter, it, () => true, version, now)
      let row = create(it.rec, it)
      row = setPath(row, `${adapter.metaPath}`, { ...(getPath(row, adapter.metaPath) || {}), [adapter.file]: entry })
      creates.push({ ...row, id: it.id })
      continue
    }
    if (!it.row || it.status === 'unveraendert' || (it.status === 'konflikt' && it.kind === 'match')) continue
    const chosen = (f) =>
      f.action === 'fill' || f.action === 'update' || (f.action === 'conflict' && fieldChoices[`${it.key}|${f.path}`] === 'new')
    const ops = it.fields
      .filter((f) => (f.mode === 'union' ? f.adds?.length : chosen(f)))
      .map((f) => ({
        path: f.path,
        mode: f.mode,
        value: f.mode === 'union' ? f.adds : f.value,
        block: f.block,
        // Write-time guard: a fill only lands on a still-empty field, an update
        // only on the value the preview saw; an explicit "Neue übernehmen" wins.
        guard: f.action === 'fill' ? 'empty' : f.action === 'update' ? hashValue(f.mine) : null,
      }))
    const entry = metaEntry(adapter, it, chosen, version, now)
    updates.push({ id: it.row.id, ops, meta: { path: adapter.metaPath, file: adapter.file, entry } })
  }
  return { creates, updates }
}

// Apply merge ops to the row AS IT IS AT WRITE TIME (used by the repositories).
// Guards re-check the field, so a value typed after the preview is never lost.
export function applyMergeOps(row, ops = [], meta = null) {
  let out = row
  for (const op of ops) {
    if (op.mode === 'union') {
      const cur = Array.isArray(getPath(out, op.path)) ? getPath(out, op.path) : []
      const have = new Set(cur.map(norm))
      out = setPath(out, op.path, [...cur, ...op.value.filter((v) => !have.has(norm(v)))])
    } else if (op.mode === 'block') {
      const cur = getPath(out, op.path)
      const found = findBlock(cur, op.block)
      if (op.guard === 'empty' && found) continue
      if (op.guard && op.guard !== 'empty' && hashValue(found ? found.inner : '') !== op.guard) continue
      out = setPath(out, op.path, upsertBlock(cur, op.block, String(op.value)))
    } else {
      const cur = getPath(out, op.path)
      if (op.guard === 'empty' && !isEmptyValue(cur)) continue
      if (op.guard && op.guard !== 'empty' && hashValue(cur) !== op.guard) continue
      out = setPath(out, op.path, op.value)
    }
  }
  if (meta) {
    const cur = getPath(out, meta.path) || {}
    out = setPath(out, meta.path, { ...cur, [meta.file]: meta.entry })
  }
  return out
}
