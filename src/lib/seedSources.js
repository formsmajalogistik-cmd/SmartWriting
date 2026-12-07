// Seed sources the app can import (files in seed/ilema/). Each pairs an
// adapter (see seedImport.js) with a LAZY loader, so the seed JSON is only
// downloaded when an import preview is opened — never at app start. The next
// seeds (Sternbilder, Bibliothek) are added here.
import { LEXICON_SEED } from './woerterbuch.js'

export const SEED_SOURCES = [
  {
    adapter: LEXICON_SEED,
    folder: 'seed/ilema',
    load: () => import('../../seed/ilema/ilema-lexikon.json').then((m) => m.default),
  },
]

// MERGE sources feed the author's own records (seedMerge.js): fill only empty
// fields, never overwrite. One preview covers both files.
export const MERGE_SOURCES = [
  {
    type: 'merge',
    id: 'ilema-orte-pantheon',
    label: 'Orte & Pantheon',
    folder: 'seed/ilema',
    // = ORTE_FILE / PANTHEON_FILE in ilemaMerge.js (kept literal so the merge
    // logic loads with the dialog, not at app start)
    files: ['ilema-orte.json', 'ilema-pantheon.json'],
    load: () =>
      Promise.all([
        import('../../seed/ilema/ilema-orte.json').then((m) => m.default),
        import('../../seed/ilema/ilema-pantheon.json').then((m) => m.default),
      ]).then(([orte, pantheon]) => ({ orte, pantheon })),
  },
]

export const seedSourceFor = (adapterId) => SEED_SOURCES.find((s) => s.adapter.id === adapterId) || null

// MULTI-PART sources (one preview, several tables): Wissen and Sternbilder.
export const BUNDLE_SOURCES = [
  {
    type: 'bundle',
    id: 'wissen',
    label: 'Wissen (Bibliothek)',
    folder: 'seed/ilema',
    files: ['bibliothek'],
    shownFiles: ['bibliothek/*.md (10 Dokumente)'],
    load: () => import('./seedBundles.js').then((m) => m.loadLibrary()),
  },
  {
    type: 'bundle',
    id: 'sternbilder',
    label: 'Sternbilder (Nachthimmel)',
    folder: 'seed/ilema',
    files: ['ilema-sternbilder.json'],
    shownFiles: ['ilema-sternbilder.json'],
    load: () => import('./seedBundles.js').then((m) => m.loadSky()),
  },
]
export const bundleSourceFor = (id) => BUNDLE_SOURCES.find((s) => s.id === id) || null
