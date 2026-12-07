// Multi-part seed sources (Wissen, Sternbilder) — loaded only when the import
// preview opens. Each source returns { data, plan(data, snapshot, newId) }.
// plan → { parts: [...], files: [{ file, version, partIds }] }
//   part (upsert): { id, label, kind: 'upsert', table, adapter, plan }
//   part (fill):   { id, label, kind: 'fill', table, items, file, version }
import { planSeedImport } from './seedImport.js'
import { buildLibrarySeed, LIBRARY_SEED, LIBRARY_FILE } from './library.js'
import { constellationSeed, skyStarSeed, SKY_CHART_SEED, planFamilyStars, SKY_FILE } from './sky/skySeed.js'

// --- Wissen ------------------------------------------------------------------------
export async function loadLibrary() {
  const loaders = import.meta.glob('../../seed/ilema/bibliothek/*.md', { query: '?raw', import: 'default' })
  const files = await Promise.all(
    Object.entries(loaders).map(async ([path, load]) => ({ name: path.split('/').pop(), text: await load() })),
  )
  const index = (await import('../../seed/ilema/bibliothek-index.json')).default
  return { data: buildLibrarySeed(files, Array.isArray(index) ? index : []), plan: planLibrary }
}

export function planLibrary(data, snap, newId) {
  const plan = planSeedImport(LIBRARY_SEED, data, snap.loreDocs || [], { newId: (k) => newId('lore_docs', k) })
  return {
    parts: [{ id: 'lore_docs', label: 'Dokumente', kind: 'upsert', table: 'lore_docs', adapter: LIBRARY_SEED, plan }],
    files: [{ file: LIBRARY_FILE, version: plan.version, partIds: ['lore_docs'] }],
  }
}

// --- Sternbilder ---------------------------------------------------------------------
export async function loadSky() {
  const json = (await import('../../seed/ilema/ilema-sternbilder.json')).default
  return { data: json, plan: planSky }
}

export function planSky(json, snap, newId) {
  const chars = snap.characters || []
  const cAd = constellationSeed(chars)
  const pc = planSeedImport(cAd, json, snap.constellations || [], { newId: (k) => newId('constellations', k) })
  const sAd = skyStarSeed(chars)
  const ps = planSeedImport(sAd, json, snap.skyStars || [], { newId: (k) => newId('sky_stars', k) })
  // One chart per project: a hand-made one is matched (and becomes a Konflikt).
  const chartAd = { ...SKY_CHART_SEED, matchUnlinked: (rec, rows) => rows[0] || null }
  const pk = planSeedImport(chartAd, json, snap.skyChart ? [snap.skyChart] : [], { newId: (k) => newId('sky_chart', k) })

  const conById = new Map()
  const idForElement = (el) => {
    const it = pc.items.find((i) => String(i.record.element_en).toLowerCase() === String(el).toLowerCase())
    if (!it) return null
    const id = it.row?.id || it.id
    if (id) conById.set(id, it.record)
    return id
  }
  const labelFor = (id) => {
    const r = conById.get(id)
    return r ? `${r.god} (${r.element_de})` : id
  }
  const family = planFamilyStars(json, chars, idForElement, labelFor)
  return {
    parts: [
      { id: 'constellations', label: 'Sternbilder', kind: 'upsert', table: 'constellations', adapter: cAd, plan: pc },
      { id: 'sky_stars', label: 'Sterne', kind: 'upsert', table: 'sky_stars', adapter: sAd, plan: ps, big: true },
      { id: 'sky_chart', label: 'Himmelskarte', kind: 'upsert', table: 'sky_chart', adapter: chartAd, plan: pk },
      { id: 'family', label: 'Familiensterne', kind: 'fill', table: 'characters', items: family, file: SKY_FILE, version: String(json?.version ?? '') },
    ],
    files: [{ file: SKY_FILE, version: String(json?.version ?? ''), partIds: ['constellations', 'sky_stars', 'sky_chart', 'family'] }],
  }
}
