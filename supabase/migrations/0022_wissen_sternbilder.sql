-- ===========================================================================
-- 0022 — WISSEN (lore_docs) + STERNBILDER (constellations, sky_stars, sky_chart)
--
-- All four tables carry the seed-import PROVENANCE fields (see 0020):
--   seed_file, seed_version, seed_key, seed_hash, import_hash, imported_at,
--   app_edited_at — NULL for rows made in the app.
-- Additive and re-runnable: every column also via ADD COLUMN IF NOT EXISTS.
-- No UNIQUE constraints (a duplicate must never wedge a sync push); the app
-- keeps one sky_chart per project.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- lore_docs — the library (Wissen). body is Markdown; category is free text
-- (Sprache, Welt, Kultur, or the author's own); sort_order within a category.
-- ---------------------------------------------------------------------------
create table if not exists public.lore_docs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.lore_docs
  add column if not exists user_id        uuid references auth.users (id) on delete cascade,
  add column if not exists project_id     uuid references public.projects (id) on delete cascade,
  add column if not exists slug           text not null default '',
  add column if not exists title          text not null default '',
  add column if not exists category       text not null default '',
  add column if not exists body           text not null default '',
  add column if not exists source         text not null default '',
  add column if not exists source_version text not null default '',
  add column if not exists sort_order     integer not null default 0,
  add column if not exists seed_file      text,
  add column if not exists seed_version   text,
  add column if not exists seed_key       text,
  add column if not exists seed_hash      text,
  add column if not exists import_hash    text,
  add column if not exists imported_at    timestamptz,
  add column if not exists app_edited_at  timestamptz,
  add column if not exists created_at     timestamptz not null default now(),
  add column if not exists updated_at     timestamptz not null default now();
create index if not exists lore_docs_user_id_idx    on public.lore_docs (user_id);
create index if not exists lore_docs_project_id_idx on public.lore_docs (project_id);

-- ---------------------------------------------------------------------------
-- constellations — one per creator god. stars = [{gap, height, letter}];
-- sky_anchor = {x, y} in sky units (origin top-left, y downward). A code star
-- sits at (anchor.x + cumulative gaps, anchor.y − height).
-- ---------------------------------------------------------------------------
create table if not exists public.constellations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.constellations
  add column if not exists user_id       uuid references auth.users (id) on delete cascade,
  add column if not exists project_id    uuid references public.projects (id) on delete cascade,
  add column if not exists god_name      text not null default '',
  add column if not exists character_id  uuid references public.characters (id) on delete set null,
  add column if not exists element_en    text not null default '',
  add column if not exists element_de    text not null default '',
  add column if not exists pair_partner  text not null default '',
  add column if not exists root          text not null default '',
  add column if not exists colour        text not null default '#ffffff',
  add column if not exists stars         jsonb not null default '[]'::jsonb,
  add column if not exists sky_anchor    jsonb not null default '{"x":0,"y":0}'::jsonb,
  add column if not exists sort_order    integer not null default 0,
  add column if not exists seed_file     text,
  add column if not exists seed_version  text,
  add column if not exists seed_key      text,
  add column if not exists seed_hash     text,
  add column if not exists import_hash   text,
  add column if not exists imported_at   timestamptz,
  add column if not exists app_edited_at timestamptz,
  add column if not exists created_at    timestamptz not null default now(),
  add column if not exists updated_at    timestamptz not null default now();
create index if not exists constellations_user_id_idx      on public.constellations (user_id);
create index if not exists constellations_project_id_idx   on public.constellations (project_id);
create index if not exists constellations_character_id_idx on public.constellations (character_id);

-- ---------------------------------------------------------------------------
-- sky_stars — ONE ROW PER LESSER STAR (each edits and syncs on its own).
--   brightness 0–0.45 (dim) or 0.55–0.90 (bright); 0.45–0.55 is the anchor
--   level and never used. character_ids = jsonb list of character ids (no FK:
--   a deleted card simply drops out). origin 'seed' | 'user'.
-- ---------------------------------------------------------------------------
create table if not exists public.sky_stars (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sky_stars
  add column if not exists user_id       uuid references auth.users (id) on delete cascade,
  add column if not exists project_id    uuid references public.projects (id) on delete cascade,
  add column if not exists x             double precision not null default 0,
  add column if not exists y             double precision not null default 0,
  add column if not exists brightness    double precision not null default 0.25,
  add column if not exists name          text,
  add column if not exists character_ids jsonb not null default '[]'::jsonb,
  add column if not exists notes         text not null default '',
  add column if not exists origin        text not null default 'user',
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
  if not exists (select 1 from pg_constraint where conname = 'sky_stars_brightness_chk') then
    alter table public.sky_stars add constraint sky_stars_brightness_chk
      check (brightness >= 0 and brightness <= 0.9 and not (brightness > 0.45 and brightness < 0.55));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sky_stars_origin_chk') then
    alter table public.sky_stars add constraint sky_stars_origin_chk check (origin in ('seed', 'user'));
  end if;
end
$$;
create index if not exists sky_stars_user_id_idx    on public.sky_stars (user_id);
create index if not exists sky_stars_project_id_idx on public.sky_stars (project_id);

-- ---------------------------------------------------------------------------
-- sky_chart — one row per project: size of the sky + the height-code rules.
-- ---------------------------------------------------------------------------
create table if not exists public.sky_chart (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sky_chart
  add column if not exists user_id       uuid references auth.users (id) on delete cascade,
  add column if not exists project_id    uuid references public.projects (id) on delete cascade,
  add column if not exists width         double precision not null default 538.29,
  add column if not exists height        double precision not null default 380.61,
  add column if not exists note          text not null default '',
  add column if not exists code_rules    jsonb not null default '{}'::jsonb,
  add column if not exists seed_file     text,
  add column if not exists seed_version  text,
  add column if not exists seed_key      text,
  add column if not exists seed_hash     text,
  add column if not exists import_hash   text,
  add column if not exists imported_at   timestamptz,
  add column if not exists app_edited_at timestamptz,
  add column if not exists created_at    timestamptz not null default now(),
  add column if not exists updated_at    timestamptz not null default now();
create index if not exists sky_chart_user_id_idx    on public.sky_chart (user_id);
create index if not exists sky_chart_project_id_idx on public.sky_chart (project_id);

-- ---------------------------------------------------------------------------
-- updated_at triggers + RLS (user_id = auth.uid()) on all four tables
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['lore_docs', 'constellations', 'sky_stars', 'sky_chart'] loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('drop policy if exists %I_insert on public.%I', t, t);
    execute format('drop policy if exists %I_update on public.%I', t, t);
    execute format('drop policy if exists %I_delete on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (user_id = auth.uid())', t, t);
    execute format('create policy %I_insert on public.%I for insert to authenticated with check (user_id = auth.uid())', t, t);
    execute format('create policy %I_update on public.%I for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t, t);
    execute format('create policy %I_delete on public.%I for delete to authenticated using (user_id = auth.uid())', t, t);
  end loop;
end
$$;

-- "Familiensterne" lives in characters.card.family_constellation_id (card is
-- jsonb already — no schema change).
