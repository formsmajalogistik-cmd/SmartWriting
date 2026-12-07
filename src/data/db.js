// IndexedDB setup via `idb`. One database, one object store per SPEC table.
// Indexes on project_id (and chapter_id for character_locations) keep all
// queries project-scoped and fast.
import { openDB } from 'idb'

const DB_NAME = 'smartwriting'
const DB_VERSION = 18

export const STORES = {
  projects: 'projects',
  chapters: 'chapters',
  characters: 'characters',
  places: 'places',
  character_locations: 'character_locations',
  events: 'events',
  // Per-project map regions (Phase 3): named, coloured areas. The per-cell
  // assignment lives on the terrain row (terrains.regions byte layer).
  regions: 'regions',
  // Per-project authored routes (Phase 3, Stage C): named ordered place paths.
  routes: 'routes',
  // Quick brainstorming captures (Ideen tab).
  ideas: 'ideas',
  // Named geography (rivers/forests/…): map text labels, #-linkable.
  geo_features: 'geo_features',
  // Reservoir of available names for minor/background characters (Namenspool).
  name_pool: 'name_pool',
  // Character relationships (one row per fact; inverses are derived).
  relationships: 'relationships',
  // The in-universe Chronik (dated world history relative to Book 1).
  timeline_entries: 'timeline_entries',
  // Praemali translator: user lexicon additions (project_id NULLABLE — null =
  // global) and the saved-phrase library. Soft-deleted via deleted_at.
  custom_lexicon_entries: 'custom_lexicon_entries',
  saved_phrases: 'saved_phrases',
  // The per-project Praemali-Wörterbuch (lexicon table) and the seed-import log.
  lexicon: 'lexicon',
  seed_imports: 'seed_imports',
  // Wissen (library) and Sternbilder (night sky).
  lore_docs: 'lore_docs',
  constellations: 'constellations',
  sky_stars: 'sky_stars',
  sky_chart: 'sky_chart',
  // Per-version chapter prose (the chapter row mirrors its active version's body).
  chapter_versions: 'chapter_versions',
  // Per-project 3D terrain (Phase 3, Stage A). One row per project.
  terrains: 'terrains',
  // Local-backend image blobs (the Supabase backend uses Storage instead).
  portraits: 'portraits',
  // Local-backend Drive linkage (the Supabase backend uses the drive_backup table).
  drive: 'drive',
  // Local-first outgoing sync: a coalescing queue of pending row mutations
  // (keyPath 'key' = "table:id") and small key/value sync bookkeeping.
  sync_queue: 'sync_queue',
  sync_meta: 'sync_meta',
}

// Stores whose row mutations are recorded for outgoing sync (they map 1:1 to a
// Supabase table). Portraits (binary blobs) and Drive linkage are device-local
// and deliberately NOT synced yet; the queue/meta stores are infra.
export const SYNCED_STORES = new Set([
  STORES.projects,
  STORES.chapters,
  STORES.chapter_versions,
  STORES.characters,
  STORES.places,
  STORES.character_locations,
  STORES.events,
  STORES.regions,
  STORES.routes,
  STORES.ideas,
  STORES.geo_features,
  STORES.name_pool,
  STORES.relationships,
  STORES.timeline_entries,
  STORES.terrains,
  STORES.custom_lexicon_entries,
  STORES.saved_phrases,
  STORES.lexicon,
  STORES.seed_imports,
  STORES.lore_docs,
  STORES.constellations,
  STORES.sky_stars,
  STORES.sky_chart,
])

// --- reference-field sanitisation -------------------------------------------
// Postgres uuid columns accept a real id or NULL — never ''. UI form state can
// produce '' for "no selection", so EVERY write of a synced row coerces empty
// strings to null on `id`/`*_id` keys. Applied at the lowest write layer
// (instrumented put below) and again at push time (remoteSupabase), so the
// database can never see "" regardless of UI state.
export function nullifyEmptyRefs(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return row
  let out = row
  for (const [k, v] of Object.entries(row)) {
    if (v === '' && (k === 'id' || k.endsWith('_id'))) {
      if (out === row) out = { ...row }
      out[k] = null
    }
  }
  return out
}

// One-time repair at app start: rows written BEFORE this guard may still carry
// '' in reference fields. Re-putting the cleaned row goes through the
// instrumented put, so it also (re)queues the row — stuck pushes then retry
// with valid data and drain. Safe to run repeatedly (no-op once clean).
export async function repairEmptyRefs() {
  const db = await getDb()
  for (const store of SYNCED_STORES) {
    const rows = await db.getAll(store).catch(() => [])
    for (const r of rows) {
      const clean = nullifyEmptyRefs(r)
      if (clean !== r) await db.put(store, clean)
    }
  }
}

// --- outgoing-mutation recorder --------------------------------------------
// A registered sink is called after every successful db.put / db.delete on a
// SYNCED store, so the local-first layer can queue the change for Supabase.
// Null by default → the pure `local` / `supabase` backends record nothing and
// behave exactly as before. Recording is suspended while hydrating (writing
// server rows into the cache must not re-queue them for push).
let mutationSink = null
let recordingSuspended = false
export function setSyncSink(fn) { mutationSink = fn || null }
export function suspendSync(v) { recordingSuspended = !!v }
function record(store, id, op, row) {
  if (!mutationSink || recordingSuspended) return
  if (!SYNCED_STORES.has(store) || id == null) return
  try {
    mutationSink({
      table: store,
      id,
      op,
      updated_at: row?.updated_at,
      // Which project the row belongs to (a project row IS its own project) —
      // needed so a delete can write a project-scoped tombstone after the row
      // itself is gone.
      project_id: store === STORES.projects ? id : (row?.project_id ?? null),
    })
  } catch {
    /* never let sync bookkeeping break a local write */
  }
}

let _dbPromise = null
let _rawDb = null

// The SYNC ENGINE's own handle: the same database, but its put/delete are NOT
// recorded for outgoing sync. Applying server rows goes through this handle,
// so a write the author makes WHILE a pull is being applied is still recorded
// (a global "suspend recording" switch used to swallow such writes).
export async function getSilentDb() {
  await getDb()
  return _rawDb
}

export function getDb() {
  if (!_dbPromise) {
    _dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, tx) {
        if (!db.objectStoreNames.contains(STORES.projects)) {
          db.createObjectStore(STORES.projects, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(STORES.chapters)) {
          const s = db.createObjectStore(STORES.chapters, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.characters)) {
          const s = db.createObjectStore(STORES.characters, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.places)) {
          const s = db.createObjectStore(STORES.places, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.character_locations)) {
          const s = db.createObjectStore(STORES.character_locations, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
          s.createIndex('chapter_id', 'chapter_id')
        }
        if (!db.objectStoreNames.contains(STORES.events)) {
          const s = db.createObjectStore(STORES.events, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.portraits)) {
          // keyed by storage path; value: { path, blob }
          db.createObjectStore(STORES.portraits, { keyPath: 'path' })
        }
        if (!db.objectStoreNames.contains(STORES.drive)) {
          // single row keyed by 'me' (the single local user)
          db.createObjectStore(STORES.drive, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(STORES.chapter_versions)) {
          const s = db.createObjectStore(STORES.chapter_versions, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
          s.createIndex('chapter_id', 'chapter_id')
        }
        if (!db.objectStoreNames.contains(STORES.terrains)) {
          const s = db.createObjectStore(STORES.terrains, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.regions)) {
          const s = db.createObjectStore(STORES.regions, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.routes)) {
          const s = db.createObjectStore(STORES.routes, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.ideas)) {
          const s = db.createObjectStore(STORES.ideas, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.geo_features)) {
          const s = db.createObjectStore(STORES.geo_features, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.name_pool)) {
          const s = db.createObjectStore(STORES.name_pool, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.relationships)) {
          const s = db.createObjectStore(STORES.relationships, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.timeline_entries)) {
          const s = db.createObjectStore(STORES.timeline_entries, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.custom_lexicon_entries)) {
          // NOTE: project_id may be null (global entries) — nulls aren't
          // indexed, so list queries use getAll + filter, not this index.
          const s = db.createObjectStore(STORES.custom_lexicon_entries, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.saved_phrases)) {
          const s = db.createObjectStore(STORES.saved_phrases, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.lexicon)) {
          const s = db.createObjectStore(STORES.lexicon, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        if (!db.objectStoreNames.contains(STORES.seed_imports)) {
          const s = db.createObjectStore(STORES.seed_imports, { keyPath: 'id' })
          s.createIndex('project_id', 'project_id')
        }
        for (const name of [STORES.lore_docs, STORES.constellations, STORES.sky_stars, STORES.sky_chart]) {
          if (!db.objectStoreNames.contains(name)) {
            const s = db.createObjectStore(name, { keyPath: 'id' })
            s.createIndex('project_id', 'project_id')
          }
        }
        if (!db.objectStoreNames.contains(STORES.sync_queue)) {
          // keyPath 'key' = "table:id" so repeated edits to a row COALESCE into
          // one pending entry (we push the row's latest local state).
          db.createObjectStore(STORES.sync_queue, { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains(STORES.sync_meta)) {
          db.createObjectStore(STORES.sync_meta, { keyPath: 'key' })
        }
        // v15: every existing chapter link becomes "anwesend" (present). Written
        // straight through the upgrade transaction, so it is NOT queued for
        // sync — the server's column default migrates its rows the same way.
        if (oldVersion > 0 && oldVersion < 15) {
          tx.objectStore(STORES.character_locations).openCursor().then(function step(cursor) {
            if (!cursor) return
            if (!cursor.value.presence) cursor.update({ ...cursor.value, presence: 'anwesend' })
            return cursor.continue().then(step)
          })
        }
        // Backfill (lose no text): every existing chapter gets a "Version 1"
        // copying its current body, set as the active version.
        if (oldVersion > 0 && oldVersion < 5) {
          const chapters = tx.objectStore(STORES.chapters)
          const versions = tx.objectStore(STORES.chapter_versions)
          chapters.openCursor().then(function step(cursor) {
            if (!cursor) return
            const ch = cursor.value
            if (!ch.active_version_id) {
              const vid =
                typeof crypto !== 'undefined' && crypto.randomUUID
                  ? crypto.randomUUID()
                  : `${ch.id}-v1`
              versions.put({
                id: vid,
                project_id: ch.project_id,
                chapter_id: ch.id,
                version_number: 1,
                label: 'Version 1',
                body: ch.body ?? '',
                created_at: ch.updated_at || new Date().toISOString(),
                updated_at: ch.updated_at || new Date().toISOString(),
              })
              cursor.update({ ...ch, active_version_id: vid })
            }
            return cursor.continue().then(step)
          })
        }
      },
    }).then((raw) => {
      _rawDb = raw
      return instrument(raw)
    })
  }
  return _dbPromise
}

// Wrap the idb database so every db.put / db.delete on a SYNCED store is
// recorded for outgoing sync AFTER it commits. Transaction-based writes
// (tx.store.put/delete, used only for cascade child deletes) are intentionally
// NOT recorded — the server's ON DELETE CASCADE removes those children when the
// recorded parent delete is pushed. All other db methods pass straight through.
function instrument(db) {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === 'put') {
        return async (store, val, key) => {
          // '' in uuid reference fields must never reach storage (→ NULL).
          const clean = SYNCED_STORES.has(store) ? nullifyEmptyRefs(val) : val
          const res = await target.put(store, clean, key)
          record(store, clean?.id ?? key ?? res, 'upsert', clean)
          return res
        }
      }
      if (prop === 'delete') {
        return async (store, key) => {
          // Read the row BEFORE deleting so the sync record still knows its
          // project (for the server-side tombstone).
          let row = null
          if (SYNCED_STORES.has(store) && mutationSink && !recordingSuspended) {
            row = await target.get(store, key).catch(() => null)
          }
          const res = await target.delete(store, key)
          record(store, key, 'delete', row)
          return res
        }
      }
      const v = Reflect.get(target, prop)
      return typeof v === 'function' ? v.bind(target) : v
    },
  })
}
