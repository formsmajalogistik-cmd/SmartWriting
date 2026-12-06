-- ===========================================================================
-- 0021 — SEED MERGE (Orte & Pantheon) + Praemali chapter titles
--
-- chapters.praemali_title      the chapter's Praemali title (e.g. 'Walnasotr')
-- chapters.praemali_etymology  how the title is built
--
-- seed_meta (jsonb) — merge PROVENANCE, keyed by seed file:
--   { "ilema-orte.json": { "key": "Agrinal", "version": "1", "seed_hash": "…",
--       "imported_at": "…", "fields": { "<field>": "<hash of what the import
--       wrote>" }, "added": { "<list field>": ["<values the import added>"] } } }
--   The merge only fills EMPTY fields; "fields" lets a re-import tell a value
--   the import wrote (may be updated) from one the author wrote (never touched).
--   Added to regions and chapters here. Places and characters keep the same
--   object in card.seed_meta (card is jsonb already — no schema change).
--
-- All additive and re-runnable (ADD COLUMN IF NOT EXISTS).
-- ===========================================================================

alter table public.chapters
  add column if not exists praemali_title     text not null default '',
  add column if not exists praemali_etymology text not null default '',
  add column if not exists seed_meta          jsonb not null default '{}'::jsonb;

alter table public.regions
  add column if not exists seed_meta jsonb not null default '{}'::jsonb;
