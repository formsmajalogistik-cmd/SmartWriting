-- ===========================================================================
-- 0020 — PRAEMALI-WÖRTERBUCH (lexicon) + SEED-IMPORT log (seed_imports)
--
-- The `lexicon` table has existed since 0001_init.sql with only
-- (root, meaning, register, notes). It is brought up to date here with
-- ALTER TABLE ... ADD COLUMN IF NOT EXISTS — CREATE TABLE IF NOT EXISTS alone
-- would silently do nothing on the existing table. The old `meaning` and
-- `register` columns are left in place (unused by the app; never dropped).
--
-- One row per dictionary entry, scoped to a project:
--   kind        'root' | 'compound' | 'term' | 'function' | 'phrase'
--   root        consonant root, e.g. 'N-K-T' ('' when the entry has none)
--   headword    the main written form (for a phrase: the phrase itself)
--   gloss       English meaning (for a phrase: the translation)
--   gloss_de    German meaning (empty for now)
--   domain      semantic field / function-word category / phrase occasion
--   source      where the entry comes from (e.g. 'Wörterbuch v2.8')
--   forms       jsonb list of {template, pos, form, meaning, register, note}
--   notes       Markdown (for a phrase: "Glossierung: …")
--   name_links  names (gods, places, characters) built on this root
--   anchor_name the Phase 3 anchor name, if any
--
-- PROVENANCE (filled by the seed import; NULL for entries made in the app):
--   seed_file     seed file name, e.g. 'ilema-lexikon.json'
--   seed_version  that file's version at the last import
--   seed_key      the record's stable key in the seed ('n-k-t', 'fn:ak', …)
--   seed_hash     hash of the SEED record as it was last imported
--   import_hash   hash of the ROW content as the import last wrote it —
--                 if the row's current content hashes differently, it was
--                 edited in the app (drives the re-import conflict rule)
--   imported_at   when the import last wrote this row
--   app_edited_at when the row was last edited in the app
-- ===========================================================================

create table if not exists public.lexicon (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  project_id  uuid not null references public.projects (id) on delete cascade,
  root        text not null default '',
  notes       text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.lexicon
  add column if not exists user_id       uuid references auth.users (id) on delete cascade,
  add column if not exists project_id    uuid references public.projects (id) on delete cascade,
  add column if not exists kind          text not null default 'root',
  add column if not exists root          text not null default '',
  add column if not exists headword      text not null default '',
  add column if not exists gloss         text not null default '',
  add column if not exists gloss_de      text not null default '',
  add column if not exists domain        text not null default '',
  add column if not exists source        text not null default '',
  add column if not exists forms         jsonb not null default '[]'::jsonb,
  add column if not exists notes         text not null default '',
  add column if not exists name_links    text[] not null default '{}'::text[],
  add column if not exists anchor_name   text not null default '',
  add column if not exists seed_file     text,
  add column if not exists seed_version  text,
  add column if not exists seed_key      text,
  add column if not exists seed_hash     text,
  add column if not exists import_hash   text,
  add column if not exists imported_at   timestamptz,
  add column if not exists app_edited_at timestamptz,
  add column if not exists created_at    timestamptz not null default now(),
  add column if not exists updated_at    timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'lexicon_kind_chk') then
    alter table public.lexicon add constraint lexicon_kind_chk
      check (kind in ('root', 'compound', 'term', 'function', 'phrase'));
  end if;
end
$$;

create index if not exists lexicon_user_id_idx    on public.lexicon (user_id);
create index if not exists lexicon_project_id_idx on public.lexicon (project_id);
create index if not exists lexicon_seed_idx       on public.lexicon (project_id, seed_file, seed_key);

drop trigger if exists set_updated_at on public.lexicon;
create trigger set_updated_at before update on public.lexicon
  for each row execute function public.set_updated_at();

alter table public.lexicon enable row level security;
drop policy if exists lexicon_select on public.lexicon;
drop policy if exists lexicon_insert on public.lexicon;
drop policy if exists lexicon_update on public.lexicon;
drop policy if exists lexicon_delete on public.lexicon;
create policy lexicon_select on public.lexicon
  for select to authenticated using (user_id = auth.uid());
create policy lexicon_insert on public.lexicon
  for insert to authenticated with check (user_id = auth.uid());
create policy lexicon_update on public.lexicon
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy lexicon_delete on public.lexicon
  for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- seed_imports — one row per confirmed import (the import log).
--   target   which table the seed went into ('lexicon', later others)
--   counts   jsonb, e.g. {"neu":224,"geaendert":0,"unveraendert":0,
--            "konflikt":0,"konflikt_meine":0,"konflikt_neu":0,
--            "konflikt_uebersprungen":0,"nicht_mehr_in_quelle":0,"geloescht":0}
-- ---------------------------------------------------------------------------
create table if not exists public.seed_imports (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  project_id   uuid not null references public.projects (id) on delete cascade,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.seed_imports
  add column if not exists user_id      uuid references auth.users (id) on delete cascade,
  add column if not exists project_id   uuid references public.projects (id) on delete cascade,
  add column if not exists target       text not null default '',
  add column if not exists seed_file    text not null default '',
  add column if not exists seed_version text not null default '',
  add column if not exists counts       jsonb not null default '{}'::jsonb,
  add column if not exists created_at   timestamptz not null default now(),
  add column if not exists updated_at   timestamptz not null default now();

create index if not exists seed_imports_user_id_idx    on public.seed_imports (user_id);
create index if not exists seed_imports_project_id_idx on public.seed_imports (project_id, created_at);

drop trigger if exists set_updated_at on public.seed_imports;
create trigger set_updated_at before update on public.seed_imports
  for each row execute function public.set_updated_at();

alter table public.seed_imports enable row level security;
drop policy if exists seed_imports_select on public.seed_imports;
drop policy if exists seed_imports_insert on public.seed_imports;
drop policy if exists seed_imports_update on public.seed_imports;
drop policy if exists seed_imports_delete on public.seed_imports;
create policy seed_imports_select on public.seed_imports
  for select to authenticated using (user_id = auth.uid());
create policy seed_imports_insert on public.seed_imports
  for insert to authenticated with check (user_id = auth.uid());
create policy seed_imports_update on public.seed_imports
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy seed_imports_delete on public.seed_imports
  for delete to authenticated using (user_id = auth.uid());
