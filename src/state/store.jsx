// Central app store: wraps the repository, holds loaded data for the active
// project, and exposes actions. Components never touch the repository directly;
// they call these actions, which mutate via the repo and refresh local state.
import { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getRepository, DATA_BACKEND } from '../data/repository.js'
import { characterImagePaths, primaryImagePath, isLocalOnlyPath } from '../lib/portraits.js'
import {
  hydrateProject,
  bootstrapProjects,
  setSyncProject,
  onPullApplied,
} from '../data/syncEngine.js'
import { findNameOccurrences, replaceNameReferences } from '../lib/hashlinks.js'
import { planNamePoolImport } from '../lib/namePool.js'
import { findDuplicate, wouldCycle } from '../lib/relationships.js'
import { orderedChapters, lastKnownPlaceBefore } from '../lib/timeline/timeline.js'

const ACTIVE_PROJECT_KEY = 'smartwriting.activeProjectId'
const ACTIVE_CHAPTER_KEY = 'smartwriting.activeChapterId'
const GUILLEMETS_KEY = 'smartwriting.guillemets'
const SPELLCHECK_KEY = 'smartwriting.spellcheck'

const StoreContext = createContext(null)

export function StoreProvider({ children }) {
  const [ready, setReady] = useState(false)
  const [projects, setProjects] = useState([])
  // Surfaced network state: never fail silently.
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(0)
  const clearError = useCallback(() => setError(null), [])

  // Wrap the repository so every call tracks in-flight writes (`saving`) and
  // routes failures to a visible error. Stable identity (created once).
  const repo = useMemo(() => {
    const base = getRepository()
    const wrapped = {}
    for (const key of Object.keys(base)) {
      // `list*` and `get*` are reads — they don't flip the "saving" indicator.
      const isWrite = !key.startsWith('list') && !key.startsWith('get')
      wrapped[key] = async (...args) => {
        if (isWrite) setBusy((b) => b + 1)
        try {
          const result = await base[key](...args)
          if (isWrite) setError(null)
          return result
        } catch (e) {
          setError(e?.message || String(e))
          throw e
        } finally {
          if (isWrite) setBusy((b) => b - 1)
        }
      }
    }
    return wrapped
  }, [])
  const [activeProjectId, setActiveProjectId] = useState(
    () => localStorage.getItem(ACTIVE_PROJECT_KEY) || null,
  )

  // Active-project scoped collections.
  const [chapters, setChapters] = useState([])
  const [characters, setCharacters] = useState([])
  const [places, setPlaces] = useState([])
  const [locations, setLocations] = useState([])
  const [events, setEvents] = useState([])
  const [regions, setRegions] = useState([])
  const [routes, setRoutes] = useState([])
  const [ideas, setIdeas] = useState([])
  const [geoFeatures, setGeoFeatures] = useState([])
  const [namePool, setNamePool] = useState([])
  const [relationships, setRelationships] = useState([])
  const [timelineEntries, setTimelineEntries] = useState([])
  const [customLexicon, setCustomLexicon] = useState([])
  // The per-project Praemali-Wörterbuch (lexicon table) and the seed-import log.
  const [lexicon, setLexicon] = useState([])
  const [seedImports, setSeedImports] = useState([])
  // Wissen (library) + Sternbilder (night sky).
  const [loreDocs, setLoreDocs] = useState([])
  const [constellations, setConstellations] = useState([])
  const [skyStars, setSkyStars] = useState([])
  const [skyChart, setSkyChart] = useState(null)
  const [savedPhrases, setSavedPhrases] = useState([])
  // Versions of the currently open chapter (PROSE only; metadata stays on the chapter).
  const [chapterVersions, setChapterVersions] = useState([])
  const [activeChapterId, setActiveChapterId] = useState(
    () => localStorage.getItem(ACTIVE_CHAPTER_KEY) || null,
  )

  // Editor preference: substitute typed ">"/"<" with German guillemets »/«.
  // Default ON; per-device (localStorage), toggleable in the Profil tab.
  const [editorGuillemets, setEditorGuillemetsState] = useState(
    () => localStorage.getItem(GUILLEMETS_KEY) !== '0',
  )
  const setEditorGuillemets = useCallback((on) => {
    setEditorGuillemetsState(!!on)
    localStorage.setItem(GUILLEMETS_KEY, on ? '1' : '0')
  }, [])

  // Editor preference: the BROWSER's own German spellcheck in the writing area.
  // Purely local (no service, no grammar check). Default ON; per-device.
  const [editorSpellcheck, setEditorSpellcheckState] = useState(
    () => localStorage.getItem(SPELLCHECK_KEY) !== '0',
  )
  const setEditorSpellcheck = useCallback((on) => {
    setEditorSpellcheckState(!!on)
    localStorage.setItem(SPELLCHECK_KEY, on ? '1' : '0')
  }, [])

  // Top-level navigation (which view is showing) + a card to focus when its
  // view opens (e.g. clicking a #link in the editor jumps to that card).
  const [view, setView] = useState('write')
  const [focusCard, setFocusCard] = useState(null) // { kind, id } | null
  // A manuscript-search hit to jump to: opens the chapter and selects the match
  // range in the editor. { chapterId, start, end } | null.
  const [focusMatch, setFocusMatch] = useState(null)

  // --- loaders ---------------------------------------------------------
  const refreshProjects = useCallback(async () => {
    const list = await repo.listProjects()
    setProjects(list)
    return list
  }, [])

  const refreshChapters = useCallback(async (pid) => {
    const list = pid ? await repo.listChapters(pid) : []
    setChapters(list)
    return list
  }, [])
  const refreshCharacters = useCallback(async (pid) => {
    setCharacters(pid ? await repo.listCharacters(pid) : [])
  }, [])
  const refreshPlaces = useCallback(async (pid) => {
    setPlaces(pid ? await repo.listPlaces(pid) : [])
  }, [])
  const refreshLocations = useCallback(async (pid) => {
    setLocations(pid ? await repo.listCharacterLocations(pid) : [])
  }, [])
  const refreshEvents = useCallback(async (pid) => {
    setEvents(pid ? await repo.listEvents(pid) : [])
  }, [])
  const refreshRegions = useCallback(async (pid) => {
    setRegions(pid ? await repo.listRegions(pid) : [])
  }, [])
  const refreshRoutes = useCallback(async (pid) => {
    setRoutes(pid ? await repo.listRoutes(pid) : [])
  }, [])
  const refreshIdeas = useCallback(async (pid) => {
    setIdeas(pid ? await repo.listIdeas(pid) : [])
  }, [])
  const refreshGeoFeatures = useCallback(async (pid) => {
    setGeoFeatures(pid ? await repo.listGeoFeatures(pid) : [])
  }, [])
  const refreshNamePool = useCallback(async (pid) => {
    setNamePool(pid ? await repo.listNamePool(pid) : [])
  }, [])
  const refreshTimelineEntries = useCallback(async (pid) => {
    setTimelineEntries(pid ? await repo.listTimelineEntries(pid) : [])
  }, [])
  const refreshRelationships = useCallback(async (pid) => {
    setRelationships(pid ? await repo.listRelationships(pid) : [])
  }, [])
  const refreshCustomLexicon = useCallback(async (pid) => {
    setCustomLexicon(pid ? await repo.listCustomLexicon(pid) : [])
  }, [])
  const refreshSavedPhrases = useCallback(async (pid) => {
    setSavedPhrases(pid ? await repo.listSavedPhrases(pid) : [])
  }, [])
  const refreshLexicon = useCallback(async (pid) => {
    setLexicon(pid ? await repo.listLexicon(pid) : [])
  }, [])
  const refreshSeedImports = useCallback(async (pid) => {
    setSeedImports(pid ? await repo.listSeedImports(pid) : [])
  }, [])
  const refreshLoreDocs = useCallback(async (pid) => {
    setLoreDocs(pid ? await repo.listLoreDocs(pid) : [])
  }, [])
  const refreshSky = useCallback(async (pid) => {
    const [c, st, ch] = pid
      ? await Promise.all([repo.listConstellations(pid), repo.listSkyStars(pid), repo.getSkyChart(pid)])
      : [[], [], null]
    setConstellations(c)
    setSkyStars(st)
    setSkyChart(ch)
  }, [])
  const refreshChapterVersions = useCallback(async (pid, chapterId) => {
    setChapterVersions(pid && chapterId ? await repo.listChapterVersions(pid, { chapterId }) : [])
  }, [])

  // Initial load. Always reach `ready` so a load error shows the app shell
  // (with the error banner) rather than a stuck spinner.
  useEffect(() => {
    ;(async () => {
      try {
        // Local-first: a fresh device knows no projects until the list is
        // pulled from the remote (best-effort; no-op offline / non-sync modes).
        await bootstrapProjects().catch(() => {})
        const list = await refreshProjects()
        setActiveProjectId((cur) => (list.some((p) => p.id === cur) ? cur : list[0]?.id || null))
      } catch {
        /* error already surfaced via the guarded repo */
      } finally {
        setReady(true)
      }
    })()
  }, [refreshProjects])

  // When the active project changes, (re)load its collections and restore the
  // last-open chapter if it belongs to this project (survives reloads).
  useEffect(() => {
    if (activeProjectId) localStorage.setItem(ACTIVE_PROJECT_KEY, activeProjectId)
    else localStorage.removeItem(ACTIVE_PROJECT_KEY)
    ;(async () => {
      try {
        // Local-first: seed the local cache from the remote on open (best-effort;
        // no-op offline or when local changes are still queued). Reads below then
        // come from the local store, so the app works with or without a network.
        // Registering the project also starts the periodic incoming pull.
        setSyncProject(activeProjectId)
        if (activeProjectId) await hydrateProject(activeProjectId).catch(() => {})
        const [chs] = await Promise.all([
          refreshChapters(activeProjectId),
          refreshCharacters(activeProjectId),
          refreshPlaces(activeProjectId),
          refreshLocations(activeProjectId),
          refreshEvents(activeProjectId),
          refreshRegions(activeProjectId),
          refreshRoutes(activeProjectId),
          refreshIdeas(activeProjectId),
          refreshGeoFeatures(activeProjectId),
          refreshNamePool(activeProjectId),
          refreshRelationships(activeProjectId),
          refreshTimelineEntries(activeProjectId),
          refreshCustomLexicon(activeProjectId),
          refreshSavedPhrases(activeProjectId),
          refreshLexicon(activeProjectId),
          refreshSeedImports(activeProjectId),
          refreshLoreDocs(activeProjectId),
          refreshSky(activeProjectId),
        ])
        setActiveChapterId((cur) => (chs.some((c) => c.id === cur) ? cur : null))
      } catch {
        /* error already surfaced via the guarded repo */
      }
    })()
  }, [activeProjectId, refreshChapters, refreshCharacters, refreshPlaces, refreshLocations, refreshEvents, refreshRegions, refreshRoutes, refreshIdeas, refreshGeoFeatures, refreshNamePool, refreshRelationships, refreshTimelineEntries, refreshCustomLexicon, refreshSavedPhrases, refreshLexicon, refreshSeedImports, refreshLoreDocs, refreshSky])

  // Persist the active chapter so a reload reopens it.
  useEffect(() => {
    if (activeChapterId) localStorage.setItem(ACTIVE_CHAPTER_KEY, activeChapterId)
    else localStorage.removeItem(ACTIVE_CHAPTER_KEY)
  }, [activeChapterId])

  // Incoming sync: when a pull merged remote changes into the local store,
  // re-read the affected collections so the UI reflects them live.
  useEffect(() => {
    return onPullApplied(async (tables) => {
      const t = new Set(tables)
      try {
        if (t.has('projects')) await refreshProjects()
        if (t.has('chapters')) await refreshChapters(activeProjectId)
        if (t.has('characters')) await refreshCharacters(activeProjectId)
        if (t.has('places')) await refreshPlaces(activeProjectId)
        if (t.has('character_locations')) await refreshLocations(activeProjectId)
        if (t.has('events')) await refreshEvents(activeProjectId)
        if (t.has('regions')) await refreshRegions(activeProjectId)
        if (t.has('routes')) await refreshRoutes(activeProjectId)
        if (t.has('ideas')) await refreshIdeas(activeProjectId)
        if (t.has('geo_features')) await refreshGeoFeatures(activeProjectId)
        if (t.has('name_pool')) await refreshNamePool(activeProjectId)
        if (t.has('relationships')) await refreshRelationships(activeProjectId)
        // A pulled event delete may have released Chronik entries (event_id → null).
        if (t.has('timeline_entries') || t.has('events')) await refreshTimelineEntries(activeProjectId)
        // A character delivered by a pull may have taken relationships with it.
        if (t.has('characters')) await refreshRelationships(activeProjectId)
        if (t.has('custom_lexicon_entries')) await refreshCustomLexicon(activeProjectId)
        if (t.has('saved_phrases')) await refreshSavedPhrases(activeProjectId)
        if (t.has('lexicon')) await refreshLexicon(activeProjectId)
        if (t.has('seed_imports')) await refreshSeedImports(activeProjectId)
        if (t.has('lore_docs')) await refreshLoreDocs(activeProjectId)
        if (t.has('constellations') || t.has('sky_stars') || t.has('sky_chart') || t.has('characters')) await refreshSky(activeProjectId)
        if (t.has('chapter_versions') && activeChapterId) {
          await refreshChapterVersions(activeProjectId, activeChapterId)
        }
      } catch {
        /* surfaced via the guarded repo / sync status */
      }
    })
  }, [
    activeProjectId,
    activeChapterId,
    refreshProjects,
    refreshChapters,
    refreshCharacters,
    refreshPlaces,
    refreshLocations,
    refreshEvents,
    refreshRegions,
    refreshRoutes,
    refreshIdeas,
    refreshGeoFeatures,
    refreshNamePool,
    refreshRelationships,
    refreshTimelineEntries,
    refreshCustomLexicon,
    refreshSavedPhrases,
    refreshLexicon,
    refreshSeedImports,
    refreshLoreDocs,
    refreshSky,
    refreshChapterVersions,
  ])

  // Load the open chapter's versions (for the version selector / compare).
  useEffect(() => {
    refreshChapterVersions(activeProjectId, activeChapterId).catch(() => {})
  }, [activeProjectId, activeChapterId, refreshChapterVersions])

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId],
  )
  const activeChapter = useMemo(
    () => chapters.find((c) => c.id === activeChapterId) || null,
    [chapters, activeChapterId],
  )

  // ACTIVE BOOK — the top-bar book dropdown IS this context (no extra
  // setting). An explicit pick wins until a chapter switch re-derives it;
  // otherwise the active chapter's book, else the first book. '__none__'
  // (loose chapters) is a valid selection for the dropdown but resolves to no
  // book for status derivation.
  const [activeBookSel, setActiveBookSel] = useState(null)
  useEffect(() => setActiveBookSel(null), [activeChapterId, activeProjectId])
  const activeBookId = useMemo(() => {
    const books = activeProject?.settings?.books ?? []
    if (activeBookSel && books.some((b) => b.id === activeBookSel)) return activeBookSel
    if (activeBookSel === '__none__') return null
    if (activeChapter?.book && books.some((b) => b.id === activeChapter.book)) return activeChapter.book
    return books[0]?.id ?? null
  }, [activeBookSel, activeChapter, activeProject])

  // --- project actions -------------------------------------------------
  const createProject = useCallback(
    async (name) => {
      const p = await repo.createProject({ name })
      await refreshProjects()
      setActiveProjectId(p.id)
      return p
    },
    [refreshProjects],
  )
  const renameProject = useCallback(
    async (id, name) => {
      await repo.updateProject(id, { name })
      await refreshProjects()
    },
    [refreshProjects],
  )
  const deleteProject = useCallback(
    async (id) => {
      await repo.deleteProject(id)
      const list = await refreshProjects()
      setActiveProjectId((cur) => (cur === id ? list[0]?.id || null : cur))
    },
    [refreshProjects],
  )

  // --- book actions ----------------------------------------------------
  const createBook = useCallback(
    async (title) => {
      await repo.createBook(activeProjectId, { title })
      await refreshProjects()
    },
    [activeProjectId, refreshProjects],
  )
  const renameBook = useCallback(
    async (bookId, title) => {
      await repo.renameBook(activeProjectId, bookId, title)
      await refreshProjects()
    },
    [activeProjectId, refreshProjects],
  )
  const deleteBook = useCallback(
    async (bookId) => {
      await repo.deleteBook(activeProjectId, bookId)
      await refreshProjects()
      await refreshChapters(activeProjectId)
      await refreshLocations(activeProjectId)
    },
    [activeProjectId, refreshProjects, refreshChapters, refreshLocations],
  )
  // Move a book up (-1) or down (+1); book order IS the settings.books order.
  const reorderBook = useCallback(
    async (bookId, dir) => {
      const books = [...(activeProject?.settings?.books ?? [])]
      const i = books.findIndex((b) => b.id === bookId)
      const j = i + dir
      if (i < 0 || j < 0 || j >= books.length) return
      ;[books[i], books[j]] = [books[j], books[i]]
      await repo.updateProject(activeProjectId, {
        settings: { ...activeProject.settings, books },
      })
      await refreshProjects()
    },
    [activeProject, activeProjectId, refreshProjects],
  )

  // --- chapter actions -------------------------------------------------
  const createChapter = useCallback(
    async ({ book = null, title } = {}) => {
      const c = await repo.createChapter(activeProjectId, { book, title })
      await refreshChapters(activeProjectId)
      setActiveChapterId(c.id)
      return c
    },
    [activeProjectId, refreshChapters],
  )
  const updateChapter = useCallback(
    async (id, patch) => {
      const updated = await repo.updateChapter(id, patch)
      // Patch in place to avoid clobbering editor focus on every keystroke.
      setChapters((prev) => prev.map((c) => (c.id === id ? updated : c)))
      return updated
    },
    [],
  )
  const renameChapter = useCallback(
    async (id, title) => updateChapter(id, { title }),
    [updateChapter],
  )
  // Move a chapter up (-1) or down (+1) within its book; the persisted order
  // is the `number` field, so reordering swaps the two numbers (with a
  // sequential renumber as fallback if numbers ever collide).
  const reorderChapter = useCallback(
    async (id, dir) => {
      const ch = chapters.find((c) => c.id === id)
      if (!ch) return
      const list = chapters
        .filter((c) => (c.book ?? null) === (ch.book ?? null))
        .sort((a, b) => a.number - b.number)
      const i = list.findIndex((c) => c.id === id)
      const j = i + dir
      if (j < 0 || j >= list.length) return
      const other = list[j]
      if (ch.number !== other.number) {
        await updateChapter(ch.id, { number: other.number })
        await updateChapter(other.id, { number: ch.number })
      } else {
        const swapped = [...list]
        ;[swapped[i], swapped[j]] = [swapped[j], swapped[i]]
        for (let k = 0; k < swapped.length; k++) {
          if (swapped[k].number !== k + 1) await updateChapter(swapped[k].id, { number: k + 1 })
        }
      }
    },
    [chapters, updateChapter],
  )
  const deleteChapter = useCallback(
    async (id) => {
      await repo.deleteChapter(id)
      await refreshChapters(activeProjectId)
      await refreshLocations(activeProjectId)
      setActiveChapterId((cur) => (cur === id ? null : cur))
    },
    [activeProjectId, refreshChapters, refreshLocations],
  )

  // --- chapter version actions ----------------------------------------
  // Editor body writes go through the ACTIVE version (and mirror chapters.body).
  const saveChapterBody = useCallback(async (chapterId, body) => {
    const updated = await repo.saveActiveVersionBody(chapterId, body)
    setChapters((prev) => prev.map((c) => (c.id === chapterId ? updated : c)))
    // Keep the open chapter's version bodies fresh in memory so Compare and the
    // version selector reflect what was just typed (without a re-list per save).
    setChapterVersions((prev) =>
      prev.map((v) =>
        v.id === updated.active_version_id ? { ...v, body, updated_at: updated.updated_at } : v,
      ),
    )
    return updated
  }, [])
  const createVersion = useCallback(
    async (chapterId, { label, body } = {}) => {
      const v = await repo.createChapterVersion(activeProjectId, { chapterId, label, body })
      await refreshChapterVersions(activeProjectId, chapterId)
      return v
    },
    [activeProjectId, refreshChapterVersions],
  )
  const renameVersion = useCallback(
    async (versionId, label, chapterId) => {
      await repo.updateChapterVersion(versionId, { label })
      await refreshChapterVersions(activeProjectId, chapterId)
    },
    [activeProjectId, refreshChapterVersions],
  )
  const deleteVersion = useCallback(
    async (versionId, chapterId) => {
      await repo.deleteChapterVersion(versionId)
      await refreshChapterVersions(activeProjectId, chapterId)
    },
    [activeProjectId, refreshChapterVersions],
  )
  const setActiveVersion = useCallback(async (chapterId, versionId) => {
    const updated = await repo.setActiveVersion(chapterId, versionId)
    setChapters((prev) => prev.map((c) => (c.id === chapterId ? updated : c)))
    return updated
  }, [])

  // --- terrain actions (Phase 3, Stage A) -----------------------------
  // Loaded on demand (only when the map view opens) — the heights blob can be
  // tens of KB, so it is NOT pulled on every project switch. Reads/writes go
  // through the guarded repo, so errors surface in the banner and saves flip
  // the "speichert …" indicator.
  const loadTerrain = useCallback((pid) => repo.getTerrain(pid ?? activeProjectId), [activeProjectId])
  const createTerrain = useCallback(
    (opts) => repo.createTerrain(activeProjectId, opts),
    [activeProjectId],
  )
  const saveTerrain = useCallback(
    (patch) => repo.saveTerrain(activeProjectId, patch),
    [activeProjectId],
  )

  // --- region actions (map areas) -------------------------------------
  const createRegion = useCallback(
    async (opts) => {
      const r = await repo.createRegion(activeProjectId, opts || {})
      await refreshRegions(activeProjectId)
      return r
    },
    [activeProjectId, refreshRegions],
  )
  const updateRegion = useCallback(async (id, patch) => {
    const updated = await repo.updateRegion(id, patch)
    setRegions((prev) => prev.map((r) => (r.id === id ? updated : r)))
    return updated
  }, [])
  const deleteRegion = useCallback(
    async (id) => {
      await repo.deleteRegion(id)
      await refreshRegions(activeProjectId)
    },
    [activeProjectId, refreshRegions],
  )

  // --- route actions (authored journey lines) -------------------------
  const createRoute = useCallback(
    async (opts) => {
      const r = await repo.createRoute(activeProjectId, opts || {})
      await refreshRoutes(activeProjectId)
      return r
    },
    [activeProjectId, refreshRoutes],
  )
  const updateRoute = useCallback(async (id, patch) => {
    const updated = await repo.updateRoute(id, patch)
    setRoutes((prev) => prev.map((r) => (r.id === id ? updated : r)))
    return updated
  }, [])
  const deleteRoute = useCallback(
    async (id) => {
      await repo.deleteRoute(id)
      await refreshRoutes(activeProjectId)
    },
    [activeProjectId, refreshRoutes],
  )

  // --- Praemali-Wörterbuch (lexicon) -------------------------------------
  const createLexiconEntry = useCallback(
    async (fields) => {
      const e = await repo.createLexiconEntry(activeProjectId, fields || {})
      await refreshLexicon(activeProjectId)
      return e
    },
    [activeProjectId, refreshLexicon],
  )
  // Every edit made in the app stamps app_edited_at ("in der App geändert");
  // the seed re-import compares content hashes, so this is the visible marker.
  const updateLexiconEntry = useCallback(
    async (id, patch) => {
      const updated = await repo.updateLexiconEntry(id, { ...patch, app_edited_at: new Date().toISOString() })
      setLexicon((prev) => prev.map((e) => (e.id === id ? updated : e)))
      return updated
    },
    [],
  )
  const deleteLexiconEntry = useCallback(
    async (id) => {
      await repo.deleteLexiconEntry(id)
      setLexicon((prev) => prev.filter((e) => e.id !== id))
    },
    [],
  )
  // Seed import: apply the CONFIRMED writes, then log the import.
  const applySeedImport = useCallback(
    async ({ table, file, version, writes, counts }) => {
      await repo.applySeedWrites(table, activeProjectId, writes)
      const log = await repo.createSeedImport(activeProjectId, {
        target: table,
        seed_file: file,
        seed_version: version,
        counts,
      })
      if (table === 'lexicon') await refreshLexicon(activeProjectId)
      await refreshSeedImports(activeProjectId)
      return log
    },
    [activeProjectId, refreshLexicon, refreshSeedImports],
  )

  // --- Wissen (library) ----------------------------------------------------
  const loreCategories = useMemo(() => {
    const list = activeProject?.settings?.loreCategories
    return Array.isArray(list) && list.length ? list : ['Sprache', 'Welt', 'Kultur']
  }, [activeProject])
  const setLoreCategories = useCallback(
    async (list) => {
      if (!activeProjectId) return
      const clean = [...new Set((list || []).map((c) => String(c).trim()).filter(Boolean))]
      await repo.updateProject(activeProjectId, { settings: { ...(activeProject?.settings || {}), loreCategories: clean } })
      await refreshProjects()
    },
    [activeProject, activeProjectId, refreshProjects],
  )
  const createLoreDoc = useCallback(
    async (fields) => {
      const d = await repo.createLoreDoc(activeProjectId, fields || {})
      await refreshLoreDocs(activeProjectId)
      return d
    },
    [activeProjectId, refreshLoreDocs],
  )
  // Edits stamp app_edited_at; the seed re-import compares content hashes.
  const updateLoreDoc = useCallback(async (id, patch, { edit = true } = {}) => {
    const updated = await repo.updateLoreDoc(id, edit ? { ...patch, app_edited_at: new Date().toISOString() } : patch)
    setLoreDocs((prev) => prev.map((d) => (d.id === id ? updated : d)))
    return updated
  }, [])
  const deleteLoreDoc = useCallback(async (id) => {
    await repo.deleteLoreDoc(id)
    setLoreDocs((prev) => prev.filter((d) => d.id !== id))
  }, [])
  // Reordering is not an edit of the content (no app_edited_at).
  const reorderLoreDocs = useCallback(
    async (updates) => {
      for (const u of updates) await repo.updateLoreDoc(u.id, { sort_order: u.sort_order })
      await refreshLoreDocs(activeProjectId)
    },
    [activeProjectId, refreshLoreDocs],
  )

  // --- Sternbilder ------------------------------------------------------------
  const updateConstellation = useCallback(async (id, patch) => {
    const updated = await repo.updateConstellation(id, { ...patch, app_edited_at: new Date().toISOString() })
    setConstellations((prev) => prev.map((c) => (c.id === id ? updated : c)))
    return updated
  }, [])
  const createSkyStar = useCallback(
    async (fields) => {
      const st = await repo.createSkyStar(activeProjectId, { origin: 'user', ...(fields || {}) })
      setSkyStars((prev) => [...prev.filter((x) => x.id !== st.id), st])
      return st
    },
    [activeProjectId],
  )
  const updateSkyStar = useCallback(async (id, patch) => {
    const updated = await repo.updateSkyStar(id, { ...patch, app_edited_at: new Date().toISOString() })
    setSkyStars((prev) => prev.map((x) => (x.id === id ? updated : x)))
    return updated
  }, [])
  const deleteSkyStar = useCallback(async (id) => {
    await repo.deleteSkyStar(id)
    setSkyStars((prev) => prev.filter((x) => x.id !== id))
  }, [])

  // A multi-part seed import (Wissen, Sternbilder): upsert parts + optional
  // merge parts (e.g. the Familiensterne prefill on character cards), then one
  // log row per file.
  const applySeedBundle = useCallback(
    async ({ parts = [], logs = [] }) => {
      for (const p of parts) {
        const w = p.writes
        if (!w || (!w.creates?.length && !w.updates?.length && !w.deletes?.length)) continue
        await repo.applySeedWrites(p.table, activeProjectId, w)
      }
      const made = []
      for (const l of logs) {
        made.push(await repo.createSeedImport(activeProjectId, { target: l.target, seed_file: l.file, seed_version: l.version, counts: l.counts }))
      }
      const tables = new Set(parts.map((p) => p.table))
      if (tables.has('lore_docs')) await refreshLoreDocs(activeProjectId)
      if (tables.has('constellations') || tables.has('sky_stars') || tables.has('sky_chart')) await refreshSky(activeProjectId)
      if (tables.has('characters')) await refreshCharacters(activeProjectId)
      if (tables.has('lexicon')) await refreshLexicon(activeProjectId)
      await refreshSeedImports(activeProjectId)
      return made
    },
    [activeProjectId, refreshLoreDocs, refreshSky, refreshCharacters, refreshLexicon, refreshSeedImports],
  )

  // Seed MERGE (Orte & Pantheon …): confirmed writes into the author's own
  // regions, places, characters, relationships and chapters — parents first so
  // new places can point at new regions and relationships at new gods.
  const applySeedMerge = useCallback(
    async ({ writes, logs = [] }) => {
      for (const t of ['regions', 'places', 'characters', 'relationships', 'chapters']) {
        const w = writes[t]
        if (!w || (!w.creates.length && !w.updates.length)) continue
        await repo.applySeedWrites(t, activeProjectId, { creates: w.creates, updates: w.updates })
      }
      const made = []
      for (const l of logs) {
        made.push(
          await repo.createSeedImport(activeProjectId, { target: 'merge', seed_file: l.file, seed_version: l.version, counts: l.counts }),
        )
      }
      await Promise.all([
        refreshRegions(activeProjectId),
        refreshPlaces(activeProjectId),
        refreshCharacters(activeProjectId),
        refreshRelationships(activeProjectId),
        refreshChapters(activeProjectId),
      ])
      await refreshSeedImports(activeProjectId)
      return made
    },
    [activeProjectId, refreshRegions, refreshPlaces, refreshCharacters, refreshRelationships, refreshChapters, refreshSeedImports],
  )

  // --- Praemali actions (custom lexicon + saved phrases) ----------------
  const createCustomLexicon = useCallback(
    async (opts) => {
      const e = await repo.createCustomLexicon(activeProjectId, opts || {})
      await refreshCustomLexicon(activeProjectId)
      return e
    },
    [activeProjectId, refreshCustomLexicon],
  )
  const updateCustomLexicon = useCallback(
    async (id, patch) => {
      const updated = await repo.updateCustomLexicon(id, patch)
      await refreshCustomLexicon(activeProjectId)
      return updated
    },
    [activeProjectId, refreshCustomLexicon],
  )
  const deleteCustomLexicon = useCallback(
    async (id) => {
      await repo.deleteCustomLexicon(id)
      await refreshCustomLexicon(activeProjectId)
    },
    [activeProjectId, refreshCustomLexicon],
  )
  const createSavedPhrase = useCallback(
    async (opts) => {
      const p = await repo.createSavedPhrase(activeProjectId, opts || {})
      await refreshSavedPhrases(activeProjectId)
      return p
    },
    [activeProjectId, refreshSavedPhrases],
  )
  const updateSavedPhrase = useCallback(
    async (id, patch) => {
      const updated = await repo.updateSavedPhrase(id, patch)
      setSavedPhrases((prev) => prev.map((p) => (p.id === id ? updated : p)))
      return updated
    },
    [],
  )
  const deleteSavedPhrase = useCallback(
    async (id) => {
      await repo.deleteSavedPhrase(id)
      await refreshSavedPhrases(activeProjectId)
    },
    [activeProjectId, refreshSavedPhrases],
  )

  // --- character / place actions --------------------------------------
  const createCharacter = useCallback(
    async (name) => {
      const c = await repo.createCharacter(activeProjectId, { name })
      await refreshCharacters(activeProjectId)
      return c
    },
    [activeProjectId, refreshCharacters],
  )
  const updateCharacter = useCallback(
    async (id, patch) => {
      const updated = await repo.updateCharacter(id, patch)
      setCharacters((prev) => prev.map((c) => (c.id === id ? updated : c)))
      return updated
    },
    [],
  )
  const deleteCharacter = useCallback(
    async (id) => {
      await repo.deleteCharacter(id)
      await refreshCharacters(activeProjectId)
      await refreshLocations(activeProjectId)
      // The character's relationships went with it (both backends cascade).
      await refreshRelationships(activeProjectId)
    },
    [activeProjectId, refreshCharacters, refreshLocations, refreshRelationships],
  )

  // --- portrait image (Supabase Storage / local blob store) -----------
  // Storage-only: the resulting path is persisted onto the character card by
  // the editor's normal update flow, keeping a single writer of the record.
  const uploadPortrait = useCallback((characterId, blob, opts) =>
    repo.uploadPortrait(characterId, blob, opts), [])
  const getPortraitUrl = useCallback((path) => repo.getPortraitUrl(path), [])
  const deletePortrait = useCallback((path) => repo.deletePortrait(path), [])

  // Lift images that were only ever written to THIS browser's blob store
  // ("local/…" paths, from before uploads went to Storage or from an offline
  // upload) into Supabase Storage, and rewrite the card to the new paths.
  // Until this runs those images are invisible to every other device — and to
  // the Drive backup, which is where their absence was first noticed. Runs
  // best-effort before an export/backup; a failure just leaves the image local.
  // Read through a ref, so this callback keeps a STABLE identity: the Drive
  // provider debounces auto-backup on it, and a changing identity would reset
  // that timer on every refresh (auto-backup would never fire).
  const charactersRef = useRef([])
  charactersRef.current = characters

  // Merge a few card fields into a character WITHOUT a stale read: quick edits
  // (e.g. the chapter's Figuren panel) are serialised per character and always
  // merge into the freshest card, so two fast edits never undo each other.
  const cardPatchChain = useRef(new Map())
  const patchCharacterCard = useCallback((id, partial) => {
    const prev = cardPatchChain.current.get(id) || Promise.resolve()
    const next = prev
      .catch(() => {})
      .then(async () => {
        const current = charactersRef.current.find((c) => c.id === id)
        const updated = await repo.updateCharacter(id, { card: { ...(current?.card || {}), ...partial } })
        charactersRef.current = charactersRef.current.map((c) => (c.id === id ? updated : c))
        setCharacters((list) => list.map((c) => (c.id === id ? updated : c)))
        return updated
      })
    cardPatchChain.current.set(id, next)
    return next
  }, [])
  const healLocalPortraits = useCallback(async () => {
    if (DATA_BACKEND !== 'localfirst') return { healed: 0, failed: 0 }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return { healed: 0, failed: 0 }
    let healed = 0
    let failed = 0
    for (const c of charactersRef.current) {
      const paths = characterImagePaths(c)
      const localPaths = paths.filter(isLocalOnlyPath)
      if (!localPaths.length) continue
      const moved = new Map()
      for (const path of localPaths) {
        try {
          const blob = await repo.getPortraitBlob?.(path)
          if (!blob) { failed += 1; continue } // bytes live on another device
          const ext = path.split('.').pop() || 'webp'
          const next = await repo.uploadPortrait(c.id, blob, { ext, contentType: blob.type })
          if (!next || isLocalOnlyPath(next)) { failed += 1; continue } // still offline
          moved.set(path, next)
          healed += 1
        } catch {
          failed += 1
        }
      }
      if (!moved.size) continue
      const card = c.card || {}
      const nextGallery = paths.map((p) => moved.get(p) || p)
      const nextPrimary = moved.get(primaryImagePath(c)) || primaryImagePath(c)
      try {
        await repo.updateCharacter(c.id, {
          card: { ...card, gallery: nextGallery, portrait_path: nextPrimary },
        })
      } catch {
        failed += moved.size
      }
    }
    if (healed) await refreshCharacters(activeProjectId)
    return { healed, failed }
  }, [activeProjectId, refreshCharacters])
  const createPlace = useCallback(
    async (name) => {
      const p = await repo.createPlace(activeProjectId, { name })
      await refreshPlaces(activeProjectId)
      return p
    },
    [activeProjectId, refreshPlaces],
  )
  const updatePlace = useCallback(
    async (id, patch) => {
      const updated = await repo.updatePlace(id, patch)
      setPlaces((prev) => prev.map((p) => (p.id === id ? updated : p)))
      return updated
    },
    [],
  )
  const deletePlace = useCallback(
    async (id) => {
      await repo.deletePlace(id)
      await refreshPlaces(activeProjectId)
      await refreshLocations(activeProjectId)
    },
    [activeProjectId, refreshPlaces, refreshLocations],
  )

  // --- event actions ---------------------------------------------------
  // --- geo feature actions (named geography on the map) -----------------
  const createGeoFeature = useCallback(
    async (opts) => {
      const f = await repo.createGeoFeature(activeProjectId, opts || {})
      await refreshGeoFeatures(activeProjectId)
      return f
    },
    [activeProjectId, refreshGeoFeatures],
  )
  const updateGeoFeature = useCallback(
    async (id, patch) => {
      const updated = await repo.updateGeoFeature(id, patch)
      setGeoFeatures((prev) => prev.map((f) => (f.id === id ? updated : f)))
      return updated
    },
    [],
  )
  const deleteGeoFeature = useCallback(
    async (id) => {
      await repo.deleteGeoFeature(id)
      await refreshGeoFeatures(activeProjectId)
    },
    [activeProjectId, refreshGeoFeatures],
  )

  // --- idea actions (Ideen brainstorming scratchpad) --------------------
  const createIdea = useCallback(
    async (opts) => {
      const idea = await repo.createIdea(activeProjectId, opts || {})
      await refreshIdeas(activeProjectId)
      return idea
    },
    [activeProjectId, refreshIdeas],
  )
  const updateIdea = useCallback(
    async (id, patch) => {
      const updated = await repo.updateIdea(id, patch)
      setIdeas((prev) => prev.map((i) => (i.id === id ? updated : i)))
      return updated
    },
    [],
  )
  const deleteIdea = useCallback(
    async (id) => {
      await repo.deleteIdea(id)
      await refreshIdeas(activeProjectId)
    },
    [activeProjectId, refreshIdeas],
  )

  // --- Chronik actions (in-universe timeline) ---------------------------
  const createTimelineEntry = useCallback(
    async (opts) => {
      const entry = await repo.createTimelineEntry(activeProjectId, opts || {})
      await refreshTimelineEntries(activeProjectId)
      return entry
    },
    [activeProjectId, refreshTimelineEntries],
  )
  const updateTimelineEntry = useCallback(
    async (id, patch) => {
      const updated = await repo.updateTimelineEntry(id, patch)
      await refreshTimelineEntries(activeProjectId) // keeps the year order
      return updated
    },
    [activeProjectId, refreshTimelineEntries],
  )
  const deleteTimelineEntry = useCallback(
    async (id) => {
      await repo.deleteTimelineEntry(id)
      await refreshTimelineEntries(activeProjectId)
    },
    [activeProjectId, refreshTimelineEntries],
  )
  // Where each LATER book begins on the Chronik axis (Book 1 is year 0 by
  // definition). Kept in project.settings — syncs with the project row.
  const bookYearOffsets = useMemo(
    () => activeProject?.settings?.bookYearOffsets || {},
    [activeProject],
  )
  const setBookYearOffset = useCallback(
    async (bookId, value) => {
      if (!activeProjectId || !bookId) return
      const next = { ...(activeProject?.settings?.bookYearOffsets || {}) }
      const n = value === '' || value == null ? null : Math.round(Number(value))
      if (n == null || !Number.isFinite(n)) delete next[bookId]
      else next[bookId] = n
      await repo.updateProject(activeProjectId, {
        settings: { ...(activeProject?.settings || {}), bookYearOffsets: next },
      })
      await refreshProjects()
    },
    [activeProject, activeProjectId, refreshProjects],
  )

  // --- relationship actions (Beziehungen) -------------------------------
  // ONE row per fact: the inverse side and every derived family link are
  // computed on read (src/lib/relationships.js). The guards here are the last
  // line — the UI checks the same rules first and explains them in German.
  const createRelationship = useCallback(
    async ({ from_character_id, to_character_id, type, note, started_book, ended_book, uncertain, allowCycle } = {}) => {
      if (!from_character_id || !to_character_id) throw new Error('Beide Figuren müssen gewählt sein.')
      if (from_character_id === to_character_id) {
        throw new Error('Eine Figur kann keine Beziehung zu sich selbst haben.')
      }
      if (findDuplicate(relationships, { from_character_id, to_character_id, type })) {
        throw new Error('Diese Beziehung ist schon eingetragen.')
      }
      if (type === 'elternteil' && !allowCycle && wouldCycle(relationships, from_character_id, to_character_id)) {
        throw new Error('Das würde einen Kreis in der Abstammung erzeugen.')
      }
      const rel = await repo.createRelationship(activeProjectId, {
        from_character_id,
        to_character_id,
        type,
        note,
        started_book,
        ended_book,
        uncertain,
      })
      await refreshRelationships(activeProjectId)
      return rel
    },
    [activeProjectId, relationships, refreshRelationships],
  )
  const updateRelationship = useCallback(
    async (id, patch) => {
      const current = relationships.find((r) => r.id === id)
      const next = { ...current, ...patch }
      if (next.from_character_id === next.to_character_id) {
        throw new Error('Eine Figur kann keine Beziehung zu sich selbst haben.')
      }
      if (findDuplicate(relationships, next, id)) throw new Error('Diese Beziehung ist schon eingetragen.')
      if (
        next.type === 'elternteil' &&
        !patch.allowCycle &&
        (next.from_character_id !== current?.from_character_id ||
          next.to_character_id !== current?.to_character_id ||
          next.type !== current?.type) &&
        wouldCycle(
          relationships.filter((r) => r.id !== id),
          next.from_character_id,
          next.to_character_id,
        )
      ) {
        throw new Error('Das würde einen Kreis in der Abstammung erzeugen.')
      }
      const { allowCycle, ...clean } = patch
      const updated = await repo.updateRelationship(id, clean)
      setRelationships((prev) => prev.map((r) => (r.id === id ? updated : r)))
      return updated
    },
    [relationships],
  )
  const deleteRelationship = useCallback(
    async (id) => {
      await repo.deleteRelationship(id)
      await refreshRelationships(activeProjectId)
    },
    [activeProjectId, refreshRelationships],
  )

  // --- name pool actions (Namenspool) -----------------------------------
  const createNamePoolEntry = useCallback(
    async (opts) => {
      const entry = await repo.createNamePoolEntry(activeProjectId, opts || {})
      await refreshNamePool(activeProjectId)
      return entry
    },
    [activeProjectId, refreshNamePool],
  )
  const updateNamePoolEntry = useCallback(async (id, patch) => {
    const updated = await repo.updateNamePoolEntry(id, patch)
    setNamePool((prev) => prev.map((e) => (e.id === id ? updated : e)))
    return updated
  }, [])
  const deleteNamePoolEntry = useCallback(
    async (id) => {
      await repo.deleteNamePoolEntry(id)
      await refreshNamePool(activeProjectId)
    },
    [activeProjectId, refreshNamePool],
  )
  // The per-project list of protected name prefixes (main cast) — kept in
  // project.settings, so it syncs with the project row and needs no schema.
  const namePoolPrefixes = useMemo(
    () =>
      Array.isArray(activeProject?.settings?.namePoolPrefixes)
        ? activeProject.settings.namePoolPrefixes
        : [],
    [activeProject],
  )
  const setNamePoolPrefixes = useCallback(
    async (list) => {
      if (!activeProjectId) return
      await repo.updateProject(activeProjectId, {
        settings: {
          ...(activeProject?.settings || {}),
          namePoolPrefixes: (list || []).map((p) => String(p).trim()).filter(Boolean),
        },
      })
      await refreshProjects()
    },
    [activeProject, activeProjectId, refreshProjects],
  )
  // Import a parsed registry ({ names, prefixes }) into the ACTIVE project.
  // Idempotent: names already in this project's pool for the same region are
  // skipped, so re-importing the same file changes nothing. Returns
  // { imported, skipped, matchedRegions }.
  const importNamePool = useCallback(
    async (parsed) => {
      if (!activeProjectId) return { imported: 0, skipped: 0 }
      const { create, skipped, matchedRegions } = planNamePoolImport(parsed?.names || [], {
        pool: namePool,
        regions,
      })
      if (create.length) await repo.createNamePoolEntries(activeProjectId, create)
      // Seed the collision prefixes once; never overwrite an edited list.
      const seedPrefixes = parsed?.prefixes || []
      if (seedPrefixes.length && !namePoolPrefixes.length) {
        await repo.updateProject(activeProjectId, {
          settings: { ...(activeProject?.settings || {}), namePoolPrefixes: seedPrefixes },
        })
        await refreshProjects()
      }
      await refreshNamePool(activeProjectId)
      return { imported: create.length, skipped, matchedRegions }
    },
    [
      activeProject,
      activeProjectId,
      namePool,
      namePoolPrefixes,
      regions,
      refreshNamePool,
      refreshProjects,
    ],
  )
  // "Als Figur anlegen": a Randfigur prefilled from a pool entry. Geschlecht
  // goes to card.sex (männlich/weiblich; "neutral" means the name works either
  // way, so it stays for the author to set), Herkunft to the region card when
  // there is one, else to the legacy free-text origin.
  const createCharacterFromPoolName = useCallback(
    async (entry) => {
      const name = (entry?.name || '').trim()
      if (!name) return null
      const created = await repo.createCharacter(activeProjectId, { name })
      const region = entry.region_id ? regions.find((r) => r.id === entry.region_id) : null
      const patch = {
        role: 'randfigur',
        origin_region_id: region?.id || null,
        origin: region ? '' : entry.region_text || '',
        card: { ...(created.card || {}) },
      }
      if (entry.gender === 'männlich' || entry.gender === 'weiblich') patch.card.sex = entry.gender
      const updated = await repo.updateCharacter(created.id, patch)
      await refreshCharacters(activeProjectId)
      return updated
    },
    [activeProjectId, regions, refreshCharacters],
  )

  const createEvent = useCallback(
    async (title) => {
      const e = await repo.createEvent(activeProjectId, { title })
      await refreshEvents(activeProjectId)
      return e
    },
    [activeProjectId, refreshEvents],
  )
  const updateEvent = useCallback(
    async (id, patch) => {
      const updated = await repo.updateEvent(id, patch)
      setEvents((prev) => prev.map((e) => (e.id === id ? updated : e)))
      return updated
    },
    [],
  )
  const deleteEvent = useCallback(
    async (id) => {
      await repo.deleteEvent(id)
      await refreshEvents(activeProjectId)
      // Its Chronik entries were released (event_id → null, dating kept).
      await refreshTimelineEntries(activeProjectId)
    },
    [activeProjectId, refreshEvents, refreshTimelineEntries],
  )
  // Two-way chapter<->event link lives in the event's card.chapter_ids list.
  const setEventInChapter = useCallback(
    async (eventId, chapterId, present) => {
      const ev = events.find((e) => e.id === eventId)
      if (!ev) return
      const cur = Array.isArray(ev.card?.chapter_ids) ? ev.card.chapter_ids : []
      const next = present ? [...new Set([...cur, chapterId])] : cur.filter((c) => c !== chapterId)
      await updateEvent(eventId, { card: { ...ev.card, chapter_ids: next } })
    },
    [events, updateEvent],
  )

  // --- export ----------------------------------------------------------
  // Gather a complete, current snapshot of the active project for export
  // (the lexicon is read fresh, so a just-finished import is included).
  const exportSnapshot = useCallback(async () => {
    const lexiconRows = await repo.listLexicon(activeProjectId).catch(() => lexicon)
    return {
      project: activeProject,
      chapters,
      characters,
      places,
      events,
      locations,
      regions,
      routes,
      geoFeatures,
      namePool,
      relationships,
      timelineEntries,
      lexicon: lexiconRows,
      seedImports,
      loreDocs,
      constellations,
      skyStars,
      skyChart,
    }
  }, [activeProjectId, activeProject, chapters, characters, places, events, locations, regions, routes, geoFeatures, namePool, relationships, timelineEntries, lexicon, seedImports, loreDocs, constellations, skyStars, skyChart])

  // --- Drive backup linkage (read/write; Drive logic lives in DriveProvider) -
  const getDriveLink = useCallback(() => repo.getDriveLink(), [])
  const saveDriveLink = useCallback((patch) => repo.saveDriveLink(patch), [])

  // --- navigation ------------------------------------------------------
  const openCard = useCallback((kind, id) => {
    setView(kind === 'place' ? 'places' : kind === 'event' ? 'events' : 'characters')
    setFocusCard({ kind, id })
  }, [])
  const consumeFocusCard = useCallback(() => setFocusCard(null), [])

  // Jump to the map and focus an entity there (regions manager entry / geo
  // feature manager entry) — used by resolved #Region / #GeoFeature previews.
  const [mapFocus, setMapFocus] = useState(null) // { kind: 'region'|'geo', id } | null
  const openOnMap = useCallback((kind, id) => {
    setMapFocus({ kind, id })
    setView('map')
  }, [])
  const consumeMapFocus = useCallback(() => setMapFocus(null), [])

  // Open the Praemali workspace on a Wörterbuch entry (global Suche).
  const [lexiconFocus, setLexiconFocus] = useState(null) // entry id | null
  const openLexiconEntry = useCallback((id) => {
    setLexiconFocus(id)
    setView('praemali')
  }, [])
  const consumeLexiconFocus = useCallback(() => setLexiconFocus(null), [])
  // Open a Wissen document (optionally at a heading) / centre a star in the sky.
  const [loreFocus, setLoreFocus] = useState(null) // { id, anchor } | null
  const openLoreDoc = useCallback((id, anchor = null) => {
    setLoreFocus({ id, anchor })
    setView('wissen')
  }, [])
  const consumeLoreFocus = useCallback(() => setLoreFocus(null), [])
  const [skyFocus, setSkyFocus] = useState(null) // { starId } | { constellationId } | null
  const openSkyStar = useCallback((starId) => {
    setSkyFocus({ starId, at: Date.now() })
    setView('sky')
  }, [])
  const openSkyConstellation = useCallback((constellationId) => {
    setSkyFocus({ constellationId, at: Date.now() })
    setView('sky')
  }, [])
  const consumeSkyFocus = useCallback(() => setSkyFocus(null), [])

  // Open a chapter in the writing view and (optionally) jump the editor to a
  // character range — used by manuscript search to land on the match.
  const openChapterAt = useCallback((chapterId, start = null, end = null) => {
    setActiveChapterId(chapterId)
    setView('write')
    setFocusMatch(start != null ? { chapterId, start, end } : null)
  }, [])
  const consumeFocusMatch = useCallback(() => setFocusMatch(null), [])

  // --- #reference rename helpers --------------------------------------
  // Find chapters whose body contains "#oldName" references.
  const findReferences = useCallback(
    (name) =>
      chapters
        .map((ch) => ({ chapter: ch, count: findNameOccurrences(ch.body || '', name).length }))
        .filter((r) => r.count > 0),
    [chapters],
  )
  // Rewrite "#oldName" -> "#newName" across all chapters. Returns totals.
  const renameReferences = useCallback(
    async (oldName, newName) => {
      let chaptersChanged = 0
      let refsChanged = 0
      for (const ch of chapters) {
        const { text, count } = replaceNameReferences(ch.body || '', oldName, newName)
        if (count > 0) {
          // Write through the active version so the mirror stays consistent.
          const updated = await repo.saveActiveVersionBody(ch.id, text)
          setChapters((prev) => prev.map((c) => (c.id === ch.id ? updated : c)))
          chaptersChanged += 1
          refsChanged += count
        }
      }
      return { chaptersChanged, refsChanged }
    },
    [chapters],
  )

  // --- character_locations actions ------------------------------------
  // Where a character ENDED the previous chapter (their most recent end, else
  // start) — the prefill for a newly present character's start place.
  const prefillStartPlace = useCallback(
    (chapterId, characterId) => {
      const ordered = orderedChapters(chapters, activeProject?.settings?.books ?? []).map((c) => c.id)
      const idx = ordered.indexOf(chapterId)
      return idx >= 0 ? lastKnownPlaceBefore(locations, ordered, idx, characterId) : null
    },
    [chapters, activeProject, locations],
  )
  // Link (present = true) or unlink a character. `presence` = 'anwesend'
  // (default; start place PREFILLED from the previous chapter, freely editable)
  // or 'erwaehnt' (only mentioned — never gets a place).
  const setCharacterPresent = useCallback(
    async (chapterId, characterId, present, presence = 'anwesend') => {
      if (present) {
        const mentioned = presence === 'erwaehnt'
        await repo.setCharacterLocation(activeProjectId, {
          chapterId,
          characterId,
          presence: mentioned ? 'erwaehnt' : 'anwesend',
          placeId: mentioned ? null : prefillStartPlace(chapterId, characterId),
        })
      } else {
        await repo.removeCharacterLocation(activeProjectId, { chapterId, characterId })
      }
      await refreshLocations(activeProjectId)
    },
    [activeProjectId, refreshLocations, prefillStartPlace],
  )
  // One-click switch between "anwesend" and "erwähnt" for a linked character.
  // To erwähnt: the location fields are cleared (no token, no route). Back to
  // anwesend: the start place is prefilled again like a fresh link.
  const setCharacterPresence = useCallback(
    async (chapterId, characterId, presence) => {
      const mentioned = presence === 'erwaehnt'
      const current = locations.find((l) => l.chapter_id === chapterId && l.character_id === characterId)
      // Already that presence → nothing to do (and never re-prefill a start
      // place the author has set by hand).
      if (current && (current.presence === 'erwaehnt') === mentioned) return
      await repo.setCharacterLocation(activeProjectId, {
        chapterId,
        characterId,
        presence: mentioned ? 'erwaehnt' : 'anwesend',
        ...(mentioned ? {} : { placeId: prefillStartPlace(chapterId, characterId) }),
      })
      await refreshLocations(activeProjectId)
    },
    [activeProjectId, refreshLocations, prefillStartPlace, locations],
  )
  // Start place ("von") of the chapter. Leaves the end place untouched.
  const setCharacterPlace = useCallback(
    async (chapterId, characterId, placeId) => {
      await repo.setCharacterLocation(activeProjectId, { chapterId, characterId, placeId })
      await refreshLocations(activeProjectId)
    },
    [activeProjectId, refreshLocations],
  )
  // Optional end place ("bis"): null = the character does not move this chapter.
  const setCharacterEndPlace = useCallback(
    async (chapterId, characterId, endPlaceId) => {
      await repo.setCharacterLocation(activeProjectId, { chapterId, characterId, endPlaceId })
      await refreshLocations(activeProjectId)
    },
    [activeProjectId, refreshLocations],
  )
  const setPlacePresent = useCallback(
    async (chapterId, placeId, present) => {
      if (present) {
        await repo.setPlacePresent(activeProjectId, { chapterId, placeId })
      } else {
        await repo.removePlacePresent(activeProjectId, { chapterId, placeId })
      }
      await refreshLocations(activeProjectId)
    },
    [activeProjectId, refreshLocations],
  )

  const value = {
    ready,
    saving: busy > 0,
    error,
    clearError,
    projects,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    chapters,
    characters,
    places,
    locations,
    events,
    regions,
    routes,
    ideas,
    geoFeatures,
    customLexicon,
    lexicon,
    seedImports,
    loreDocs,
    loreCategories,
    constellations,
    skyStars,
    skyChart,
    savedPhrases,
    chapterVersions,
    activeChapter,
    activeChapterId,
    setActiveChapterId,
    // navigation
    view,
    setView,
    activeBookId,
    activeBookSel,
    setActiveBookSel,
    editorGuillemets,
    setEditorGuillemets,
    editorSpellcheck,
    setEditorSpellcheck,
    focusCard,
    openCard,
    lexiconFocus,
    openLexiconEntry,
    consumeLexiconFocus,
    loreFocus,
    openLoreDoc,
    consumeLoreFocus,
    skyFocus,
    openSkyStar,
    openSkyConstellation,
    consumeSkyFocus,
    consumeFocusCard,
    focusMatch,
    openChapterAt,
    consumeFocusMatch,
    // actions
    createProject,
    renameProject,
    deleteProject,
    createBook,
    renameBook,
    deleteBook,
    reorderBook,
    createChapter,
    updateChapter,
    renameChapter,
    reorderChapter,
    deleteChapter,
    saveChapterBody,
    createVersion,
    renameVersion,
    deleteVersion,
    setActiveVersion,
    loadTerrain,
    createTerrain,
    saveTerrain,
    createRegion,
    updateRegion,
    deleteRegion,
    createRoute,
    updateRoute,
    deleteRoute,
    createLexiconEntry,
    updateLexiconEntry,
    deleteLexiconEntry,
    applySeedImport,
    applySeedMerge,
    applySeedBundle,
    setLoreCategories,
    createLoreDoc,
    updateLoreDoc,
    deleteLoreDoc,
    reorderLoreDocs,
    updateConstellation,
    createSkyStar,
    updateSkyStar,
    deleteSkyStar,
    createCustomLexicon,
    updateCustomLexicon,
    deleteCustomLexicon,
    createSavedPhrase,
    updateSavedPhrase,
    deleteSavedPhrase,
    createCharacter,
    updateCharacter,
    deleteCharacter,
    uploadPortrait,
    getPortraitUrl,
    healLocalPortraits,
    deletePortrait,
    createPlace,
    updatePlace,
    deletePlace,
    createIdea,
    updateIdea,
    deleteIdea,
    createGeoFeature,
    timelineEntries,
    createTimelineEntry,
    updateTimelineEntry,
    deleteTimelineEntry,
    bookYearOffsets,
    setBookYearOffset,
    relationships,
    createRelationship,
    updateRelationship,
    deleteRelationship,
    namePool,
    createNamePoolEntry,
    updateNamePoolEntry,
    deleteNamePoolEntry,
    namePoolPrefixes,
    setNamePoolPrefixes,
    importNamePool,
    createCharacterFromPoolName,
    updateGeoFeature,
    deleteGeoFeature,
    mapFocus,
    openOnMap,
    consumeMapFocus,
    createEvent,
    updateEvent,
    deleteEvent,
    setEventInChapter,
    setCharacterPresent,
    setCharacterPresence,
    patchCharacterCard,
    setCharacterPlace,
    setCharacterEndPlace,
    setPlacePresent,
    findReferences,
    renameReferences,
    exportSnapshot,
    getDriveLink,
    saveDriveLink,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used within StoreProvider')
  return ctx
}
