// Reusable SEED IMPORT — pure planning logic (no I/O, no React).
//
// A seed is a JSON file in seed/<world>/ whose records each carry a STABLE KEY.
// Importing upserts those records into the ACTIVE project, keyed by that key,
// and remembers per row where it came from (provenance):
//   seed_file, seed_version, seed_key,
//   seed_hash   — hash of the seed record as last imported,
//   import_hash — hash of the row's CONTENT as the import last wrote it.
// A row whose current content hashes differently from import_hash has been
// edited in the app since.
//
// Re-import rules (planSeedImport):
//   a) seed record unchanged since the last import      → 'unveraendert' (skip)
//   b) seed changed, row NOT edited in the app           → 'geaendert'    (update)
//   c) seed changed, row edited in the app               → 'konflikt'     (you choose:
//                                                          keep mine / take new / skip)
//   d) rows from this seed file whose key is gone from the new seed are NEVER
//      deleted automatically — they are listed as 'nicht mehr in der Quelle'.
//   A key with no row yet is 'neu'. A row made in the app WITHOUT provenance
//   that the adapter recognises as the same thing (e.g. the same consonant
//   root) is a 'konflikt' too, so a hand-made entry is never overwritten
//   silently and never duplicated.
//
// An ADAPTER describes one seed → table mapping:
//   { id, file, label, table,
//     records(seedJson) → seed records,
//     version(seedJson) → string,
//     key(record)       → stable key,
//     toRow(record)     → row CONTENT fields (no ids, no provenance),
//     content(row)      → the same content fields read from a stored row,
//     describe(recordOrRow) → short label for lists,
//     fields?           → [[field, German label]] for the side-by-side view,
//     matchUnlinked?(record, rowsWithoutProvenance) → row | null,
//     createOnly?(record) → fields set only when the row is created,
//     diffFields?       → fields shown as a side-by-side line diff }

// --- hashing ------------------------------------------------------------------

// Stable JSON: object keys sorted at every level, so the same data always gives
// the same string (and hash) regardless of key order.
export function canonicalJson(value) {
  if (value === undefined) return 'null'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`
}

// cyrb53-style 53-bit string hash, as 14 hex digits. Synchronous and fast;
// used only to detect change, never for security.
export function hashString(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0)
  return n.toString(16).padStart(14, '0')
}

export const hashValue = (value) => hashString(canonicalJson(value))

// Was this row edited in the app since the import last wrote it?
export function isEditedSinceImport(adapter, row) {
  if (!row?.import_hash) return false
  return hashValue(adapter.content(row)) !== row.import_hash
}

// --- planning -----------------------------------------------------------------

export const STATUS_LABELS = {
  neu: 'neu',
  geaendert: 'geändert',
  unveraendert: 'unverändert',
  konflikt: 'Konflikt',
  nicht_mehr: 'nicht mehr in der Quelle',
}

// existingRows: ALL rows of the target table in the active project.
// Returns { file, version, items: [...], missing: [...], counts, duplicates }.
//   item: { key, status, record, seedHash, mapped, row?, unlinked? }
export function planSeedImport(adapter, seedJson, existingRows = [], { newId } = {}) {
  const records = adapter.records(seedJson) || []
  const version = String(adapter.version(seedJson) ?? '')
  const file = adapter.file

  const fromThisFile = existingRows.filter((r) => r.seed_file === file && r.seed_key)
  const byKey = new Map()
  const duplicates = []
  for (const r of fromThisFile) {
    if (byKey.has(r.seed_key)) duplicates.push(r)
    else byKey.set(r.seed_key, r)
  }
  let unlinkedPool = existingRows.filter((r) => !r.seed_file && !r.seed_key)

  const items = []
  const seenKeys = new Set()
  for (const record of records) {
    const key = String(adapter.key(record))
    if (seenKeys.has(key)) continue // a seed must not list a key twice; first wins
    seenKeys.add(key)
    const seedHash = hashValue(record)
    const mapped = adapter.toRow(record)
    const row = byKey.get(key)
    if (!row) {
      const match = adapter.matchUnlinked ? adapter.matchUnlinked(record, unlinkedPool) : null
      if (match) {
        unlinkedPool = unlinkedPool.filter((r) => r !== match)
        items.push({ key, status: 'konflikt', record, seedHash, mapped, row: match, unlinked: true })
      } else {
        items.push({ key, status: 'neu', record, seedHash, mapped, id: newId ? newId(key) : undefined })
      }
      continue
    }
    if (row.seed_hash === seedHash) {
      items.push({ key, status: 'unveraendert', record, seedHash, mapped, row })
    } else if (isEditedSinceImport(adapter, row)) {
      items.push({ key, status: 'konflikt', record, seedHash, mapped, row })
    } else {
      items.push({ key, status: 'geaendert', record, seedHash, mapped, row })
    }
  }

  const missing = fromThisFile
    .filter((r) => !seenKeys.has(r.seed_key) && !duplicates.includes(r))
    .map((row) => ({ key: row.seed_key, status: 'nicht_mehr', row }))

  const counts = { neu: 0, geaendert: 0, unveraendert: 0, konflikt: 0, nicht_mehr: missing.length }
  for (const it of items) counts[it.status]++
  return { file, version, items, missing, counts, duplicates, adapterId: adapter.id }
}

// Field-by-field comparison for the conflict view: [{ field, label, mine, seed, differs }].
export function compareFields(adapter, row, mapped) {
  const mine = adapter.content(row)
  const fields = adapter.fields || Object.keys(mapped).map((f) => [f, f])
  return fields.map(([field, label]) => ({
    field,
    label,
    mine: mine[field],
    seed: mapped[field],
    differs: canonicalJson(mine[field]) !== canonicalJson(mapped[field]),
  }))
}

// --- turning a plan + your decisions into writes ---------------------------------

// decisions: { conflicts: { [key]: 'mine' | 'new' | 'skip' },
//              missing:   { [rowId]: 'keep' | 'delete' } }
// Undecided conflicts are SKIPPED, undecided missing rows are KEPT.
// Returns { creates: [row], updates: [{ id, patch }], deletes: [id], counts }.
export function buildImportWrites(adapter, plan, decisions = {}, now = new Date().toISOString()) {
  const conflictChoice = decisions.conflicts || {}
  const missingChoice = decisions.missing || {}
  const prov = (it, importHash) => ({
    seed_file: plan.file,
    seed_version: plan.version,
    seed_key: it.key,
    seed_hash: it.seedHash,
    import_hash: importHash,
    imported_at: now,
  })
  const importHashOf = (mapped) => hashValue(adapter.content(mapped))

  const creates = []
  const updates = []
  const deletes = []
  const counts = {
    neu: 0,
    geaendert: 0,
    unveraendert: 0,
    konflikt: 0,
    konflikt_meine: 0,
    konflikt_neu: 0,
    konflikt_uebersprungen: 0,
    nicht_mehr_in_quelle: plan.missing.length,
    geloescht: 0,
  }
  for (const it of plan.items) {
    if (it.status === 'neu') {
      // createOnly: fields set once on creation and never compared afterwards
      // (e.g. sort order, a link to an existing card).
      const extra = adapter.createOnly ? adapter.createOnly(it.record) : {}
      creates.push({ ...it.mapped, ...extra, ...prov(it, importHashOf(it.mapped)), ...(it.id ? { id: it.id } : {}) })
      counts.neu++
    } else if (it.status === 'geaendert') {
      updates.push({ id: it.row.id, patch: { ...it.mapped, ...prov(it, importHashOf(it.mapped)) } })
      counts.geaendert++
    } else if (it.status === 'unveraendert') {
      counts.unveraendert++
    } else if (it.status === 'konflikt') {
      counts.konflikt++
      const choice = conflictChoice[it.key] || 'skip'
      if (choice === 'new') {
        updates.push({ id: it.row.id, patch: { ...it.mapped, ...prov(it, importHashOf(it.mapped)), app_edited_at: null } })
        counts.konflikt_neu++
      } else if (choice === 'mine') {
        // Content stays as you have it. The row now knows this seed version, so
        // the next import with the same seed skips it (rule a). import_hash keeps
        // describing what the import wrote LAST — for a linked hand-made entry,
        // that is what it would have written — so the row still reads as
        // "in der App geändert" and a LATER seed change asks you again.
        const importHash = it.unlinked || !it.row.import_hash ? importHashOf(it.mapped) : it.row.import_hash
        updates.push({ id: it.row.id, patch: { ...prov(it, importHash), imported_at: it.row.imported_at || now } })
        counts.konflikt_meine++
      } else {
        counts.konflikt_uebersprungen++
      }
    }
  }
  for (const m of plan.missing) {
    if (missingChoice[m.row.id] === 'delete') {
      deletes.push(m.row.id)
      counts.geloescht++
    }
  }
  return { creates, updates, deletes, counts }
}

// Does the plan need any write at all?
export function planHasWork(plan) {
  return plan.counts.neu + plan.counts.geaendert + plan.counts.konflikt + plan.counts.nicht_mehr > 0
}
