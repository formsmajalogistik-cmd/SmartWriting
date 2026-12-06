// Seed sources the app can import (files in seed/ilema/). Each pairs an
// adapter (see seedImport.js) with a LAZY loader, so the seed JSON is only
// downloaded when an import preview is opened — never at app start. The next
// seeds (Orte, Pantheon, Sternbilder, Bibliothek) are added here.
import { LEXICON_SEED } from './woerterbuch.js'

export const SEED_SOURCES = [
  {
    adapter: LEXICON_SEED,
    folder: 'seed/ilema',
    load: () => import('../../seed/ilema/ilema-lexikon.json').then((m) => m.default),
  },
]

export const seedSourceFor = (adapterId) => SEED_SOURCES.find((s) => s.adapter.id === adapterId) || null
