# Lumini Writing

A multi-project writing & worldbuilding **PWA**. You sign in, create and switch
between projects, organize Books → Chapters, write in a distraction-light
Markdown editor, and capture per-chapter metadata. As of **Phase 1b**, data is
persisted in **Supabase** (Postgres + Auth) with Row Level Security; each user
sees only their own data. (Offline/local-first reconciliation comes in a later
session — the app is online-first for now.)

**Phase 2** adds worldbuilding **character & place cards** (dedicated views with
rich fields stored in a `card` jsonb column), and rewires the chapter metadata
panel so characters/places present are **selected from those cards** (storing
ids, not names) rather than typed as free text. See "Worldbuilding cards
(Phase 2)" below. No new SQL is required — the `card` columns already exist from
the Phase 1b migration.

See `Ilema-App-SPEC.md` for the full multi-phase brief.

## Setup

Requires Node 18+ (developed on Node 22).

### 1. Create the database
In your Supabase project, open the **SQL Editor** and run the migration:

```
supabase/migrations/0001_init.sql
```

It creates the tables (`projects`, `chapters`, `characters`, `places`,
`character_locations`, plus deferred `events`/`routes`/`lexicon`), `updated_at`
triggers, and **enables Row Level Security with per-operation policies on every
table** (a user can only select/insert/update/delete rows where
`user_id = auth.uid()`). The script is re-runnable.

> Auth: the app uses **email + password**. In Supabase **Authentication →
> Providers**, ensure "Email" is enabled. For quick testing you may disable
> "Confirm email"; otherwise confirm the link before signing in.

### 1b. Create the portrait storage bucket
For character portraits, run the second migration in the **SQL Editor**:

```
supabase/migrations/0002_character_portraits_storage.sql
```

It creates a **private** bucket `character-portraits` (`public = false`) and
four RLS policies on `storage.objects` (select/insert/update/delete) scoped to
the owning user — object paths are `{user_id}/{character_id}/{file}`, and a
policy only allows access to objects whose first path segment equals
`auth.uid()`. Images are served via short-lived signed URLs; the bucket is never
public. The script is re-runnable.

(Equivalent UI path, if you prefer: Storage → New bucket → name
`character-portraits`, **Public = off** → then run just the policy statements
from the migration. Running the SQL file does both.)

### 1c. Add the events `card` column
For events-as-cards, run the third migration in the **SQL Editor**:

```
supabase/migrations/0003_events_card.sql
```

The `events` table already exists (from `0001_init.sql`) with `title`,
`place_id`, `book`, `story_order`, etc. and RLS. This migration only adds a
`card jsonb` column (holding `description`, `involved_character_ids`,
`chapter_ids`, `notes`). Re-runnable; no new RLS needed.

### 1c-2. Add the `name_pool` table (Namenspool)
For the name pool (Namen → Namenspool), run:

```
supabase/migrations/0016_name_pool.sql
```

Creates `name_pool` (per project: `name`, `region_id` → `regions` with a
`region_text` fallback, `gender`, `category`, `tags`, `notes`, `hidden`) with
indexes, the `set_updated_at` trigger and user-scoped RLS. Re-runnable
(additive `add column if not exists` for every column). The editable
collision-prefix list needs no schema — it lives in `projects.settings`.

### 1c-3. Add the `relationships` table (Beziehungen)
For character relationships (the **Beziehungen** view and the block on each
character card), run:

```
supabase/migrations/0017_relationships.sql
```

Creates `relationships` (per project: `from_character_id`, `to_character_id`,
`type`, `note`, `started_book`, `ended_book`, `uncertain`) with indexes, the
`set_updated_at` trigger, user-scoped RLS, `ON DELETE CASCADE` on both character
FKs and a CHECK against self-relationships. Re-runnable (additive
`add column if not exists` for every column).

### 1c-4. Add `character_locations.presence` (anwesend / erwähnt)
For the "anwesend" vs. "erwähnt" distinction on chapter links, run:

```
supabase/migrations/0018_character_presence.sql
```

Adds `presence text not null default 'anwesend'` (ASCII values `anwesend` |
`erwaehnt`, guarded by a CHECK). Every existing chapter link becomes
`anwesend` — the column default fills existing rows, and an explicit UPDATE
makes it idempotent. Re-runnable. On the device, IndexedDB v15 backfills the
same value locally (without queueing anything for sync).

### 1c-5. Add the `timeline_entries` table (Chronik)
For the in-universe timeline (nav entry **Chronik**), run:

```
supabase/migrations/0019_timeline_entries.sql
```

Creates `timeline_entries` (per project: `title`, `description`, `year_offset`
relative to the start of Book 1, `year_precision`, `duration_years`,
`era_label`, `related_character_ids` / `related_place_ids` /
`related_region_ids` as jsonb arrays, `event_id` → `events` with
`ON DELETE SET NULL`, `visibility`), CHECKs for the enumerations, indexes, the
`set_updated_at` trigger and user-scoped RLS. Re-runnable (`add column if not
exists` for every column). The start offsets of later books need no schema —
they live in `projects.settings.bookYearOffsets`.

### 1c-6. Bring the `lexicon` table up to date + add `seed_imports` (Wörterbuch)
For the Praemali-Wörterbuch and the seed import, run:

```
supabase/migrations/0020_lexicon_seed_import.sql
```

The `lexicon` table already exists from `0001_init.sql` with only
`root / meaning / register / notes`; this migration adds the rest with
`alter table … add column if not exists` (never relying on
`create table if not exists`, which does nothing on an existing table):
`kind` (root / compound / term / function / phrase, CHECKed), `headword`,
`gloss`, `gloss_de`, `domain`, `source`, `forms` (jsonb list of
`{template, pos, form, meaning, register, note}`), `notes` (Markdown),
`name_links` (text[]), `anchor_name`, and the provenance fields `seed_file`,
`seed_version`, `seed_key`, `seed_hash`, `import_hash`, `imported_at`,
`app_edited_at`. The old `meaning` / `register` columns stay (unused). It also
creates `seed_imports` (the import log: `target`, `seed_file`,
`seed_version`, `counts` jsonb), plus indexes, the `set_updated_at` triggers
and user-scoped RLS on both. Re-runnable.

### 1c-7. Praemali chapter titles + merge provenance
For the Praemali-Titel field and the Orte & Pantheon merge, run:

```
supabase/migrations/0021_seed_merge.sql
```

Adds `chapters.praemali_title`, `chapters.praemali_etymology`, and a
`seed_meta` jsonb (merge provenance) on `chapters` and `regions`. Places and
characters keep the same provenance in `card.seed_meta` (no schema change).
Re-runnable.

### 1c-8. Wissen + Sternbilder tables
For the library (nav **Wissen**) and the night sky (nav **Sternbilder**), run:

```
supabase/migrations/0022_wissen_sternbilder.sql
```

Creates/updates `lore_docs`, `constellations` (`character_id` → characters,
`ON DELETE SET NULL`), `sky_stars` (one row per lesser star; brightness CHECK
0–0.45 or 0.55–0.90) and `sky_chart` (one per project), each with the seed
provenance fields, `ADD COLUMN IF NOT EXISTS` for every column, the
`set_updated_at` trigger and user-scoped RLS. "Familiensterne" lives in
`characters.card.family_constellation_id` (no schema change). Re-runnable.

### 1d. (Optional) Google Drive backup table
Only needed if you offer the opt-in **Google Drive backup**. Run:

```
supabase/migrations/0004_drive_backup.sql
```

Creates `drive_backup` (one row per user, `user_id` primary key) holding the
opt-in flag and the Drive folder/file IDs, with RLS so a user can only see/touch
their own row. **No OAuth tokens are stored** — access tokens stay in browser
memory only. Re-runnable.

To enable the feature, also create a **Google OAuth Client ID** (Web
application) in Google Cloud Console, enable the Drive API, add your app origin
to *Authorized JavaScript origins*, and set `VITE_GOOGLE_CLIENT_ID` (see env
below). If unset, the Drive feature is simply hidden.

### 2. Configure env
Copy the example and fill in your project's **public** values (Supabase →
Project Settings → API):

```bash
cp .env.example .env.local
# VITE_SUPABASE_URL=...      (Project URL)
# VITE_SUPABASE_ANON_KEY=... (anon public key — NOT the service_role key)
```

`.env.local` is gitignored. The **service_role key must never** go here or
anywhere in client code.

### 3. Run

```bash
npm install
npm run dev        # http://localhost:5173
# production build + preview (exercises the real PWA service worker):
npm run build
npm run preview
```

**Install scripts (npm 11+/12):** newer npm blocks dependency install scripts
unless they are approved in `package.json` → `allowScripts`. The only one this
project needs is esbuild's `postinstall` (it checks that the right native
esbuild binary for the platform is installed), approved and pinned to the
installed version (`"esbuild@0.21.5": true`). When an update brings a new
esbuild version, re-approve it with `npm install-scripts approve esbuild`
(otherwise npm just warns again and skips the script). Older npm ignores the
field.

### Install as an app
Open the URL in Chrome/Edge or Safari and use **Install app / Add to Home
Screen**. The app shell is precached for fast loads; data syncs from Supabase
when online.

## Auth flow

- `AuthProvider` (`src/auth/AuthProvider.jsx`) wraps the app, subscribes to
  Supabase auth state, and keeps the session in React state. Supabase persists
  the session in `localStorage`, so a reload stays signed in.
- `main.jsx` gates rendering: while the session resolves it shows a splash;
  with **no session it renders only `AuthScreen`** (so no project data is ever
  reachable while logged out); with a session it mounts `StoreProvider` → `App`.
- `AuthScreen` does email/password sign-in & sign-up and surfaces auth errors.
  The topbar shows the signed-in email and a **Abmelden** (logout) button.

## How RLS protects the data

- Every table has `user_id` (and, except `projects`, `project_id`). RLS is
  **enabled on every table** with four explicit policies each (select / insert /
  update / delete), all keyed on `user_id = auth.uid()`. Inserts additionally
  carry a `WITH CHECK (user_id = auth.uid())`, so a client can't create rows
  owned by someone else.
- The browser only ever holds the **anon key**; the user's JWT (`auth.uid()`)
  is what the policies evaluate **server-side**. Even though the client also
  filters reads by the active project, the database is the real boundary — a
  tampered client still can't read or write another user's rows.
- Verified locally against Postgres with two simulated users: user B sees 0 of
  user A's rows, B's update/delete of A's rows affect 0 rows, and B inserting a
  row with A's `user_id` is rejected by the policy.

## Worldbuilding cards (Phase 2)

Two new top-bar views, scoped to the active project:

- **Figuren (Characters)** — a list of character cards with create / edit /
  delete. Top fields: `name`, `name_final` (toggle; a **provisional** badge
  shows while false), `role` (protagonist / antagonist / companion / minor /
  deity), `origin`, `language_name`, `status` (lebt / tot / unbekannt). Rich
  fields in `card` jsonb: who they are, what drives them, wound/loss, function
  in the story, relationships, secrets, arc per book (1/2/3), notes.
- **Orte (Places)** — list of place cards with create / edit / delete. Top
  fields: `name`, `name_final` (+ provisional badge), `region`, `place_type`,
  `language_name`. Rich `card` fields: short description, atmosphere/detail,
  significance, who lives/rules here, notes. Map coordinates are left untouched.

Both views have a **"Nur provisorische Namen"** filter — your running list of
names still to finalize — and edits autosave (debounced) through the same data
layer, with the global error / save-in-flight indicators from Phase 1b.

### Character portrait + physical details

The **character card only** also carries (all in the `card` jsonb — no schema
change):

- A **portrait image** at the top: upload from device, preview, replace, remove.
  Images are downscaled to ~800px on the longest side and re-encoded (WebP, JPEG
  fallback) before upload. The bytes go to a **private** Supabase Storage bucket
  (`character-portraits`); only the storage **path** is kept on the card, and
  the UI displays the image via short-lived **signed URLs**. No-image cards show
  a neutral placeholder; uploads show loading/error states.
- A compact **physical block** beneath the portrait: `age`, `species`, `height`
  (free text — e.g. "wirkt 30", "1,85 m"), a repeatable **recurring descriptors**
  list (continuity aid — add/remove individual lines), and free-text **habits**.
  The existing narrative fields (drive, wound, relationships, arc, …) follow.

Run `supabase/migrations/0002_character_portraits_storage.sql` once to create
the private bucket and its user-scoped policies (see "Storage bucket" below).
The `local` dev backend stores portrait blobs in IndexedDB instead.

**Metadata panel is now select-not-type.** "Anwesende Figuren" and "Anwesende
Orte" are searchable selectors over the project's cards. Picking stores the
card **id** (never a name). Each present character gets a place dropdown
(limited to the present places) that writes/updates a `character_locations` row
`(project_id, character_id, chapter_id, place_id)`; removing a character deletes
its row. Every selector has an inline **"＋ „…“ anlegen"** that creates a
minimal stub card (name only) and selects it immediately, so writing is never
blocked — flesh the card out later in its view.

### In-text linking (`#Name`)

In the chapter editor, typing `#` followed by characters opens an autocomplete
of matching **character** and **place** cards (👤 / 📍 icon to distinguish).
Selecting one inserts the literal text `#Name` — the Markdown stays clean and
portable, with **no hidden ids** in the prose. `#Name` (no space) is a link
token; `# ` (hash + space at line start) stays a Markdown heading.

In the **Vorschau** (preview) pane, `#Name` tokens render as links and resolve
case-insensitively (multi-word names like `#Santal Porsiran` resolve via
longest-match):

- **resolved** → indigo link; hover/tap shows a compact card preview (portrait +
  key details for a character; short description for a place) with an "open card"
  action.
- **provisional** → if the resolved card's `name_final` is false, the link is
  styled amber/dotted automatically.
- **unresolved** → if no card matches, the link is red/wavy (catches typos and
  not-yet-carded names).

**Further names (aliases):** character and place cards carry an "Aliase /
weitere Namen" list (stored in the card jsonb). A card is findable under its
main name **and** every alias; alias hits always show the card's main name, and
provisional styling follows the card. If two cards end up sharing a name, the
reference is marked **ambiguous** and listed in the Namen view — the app never
guesses which card was meant.

**German genitive / inflected forms** resolve without registering anything as an
alias: `#Zalvias Bogen` links the card *Zalvia*, `#Mortius'` links *Mortius*,
`#Amrexes` links *Amrex* (a trailing `s`, `es`, `'s` or a bare apostrophe is
retried as a base form, case-insensitively). An exact name or alias always wins
over a stripped form; if stripping could mean two different cards, the reference
stays ambiguous. The prose is **never** rewritten — the link simply spans the
form as written, and the Namen view does not flag it.

**Rename safety:** renaming a card detects existing `#OldName` references across
the project's chapters and **asks for confirmation** before rewriting them to
`#NewName` — prose is never silently changed. Genitive forms are carried over
with their ending (`#Zalvias` → `#Larenns`, or `#Mortius'` when the new name
ends in a sibilant). Declined/again-missed references simply show as unresolved.

The **Namen** view lists, project-wide, every unresolved `#reference` and every
resolved link to a not-yet-final-name card — your running "names to finalize or
fix" list, each entry linking to the chapters it appears in. Each unresolved
name has a **"Karte anlegen"** button: pick Figur / Ort / Region / Geografie and
the card is created with that name and opened for editing, after which every
existing `#reference` to it resolves. The same offer sits on unresolved links in
the preview pane — clicking one opens the four kinds right there.

### Beziehungen (character relationships)

**One row per fact.** A relationship is entered once, `from → to`, and the other
side is presented automatically — nothing is ever typed twice:

- **symmetric** types read the same from both sides: Geschwister, Ehepartner,
  Partner, Freund, Rivale, Feind, Verbündeter;
- **directional** types carry an inverse: Elternteil ↔ **Kind**, Mentor ↔
  **Schüler**, Herr ↔ **Dienender**. `from_character_id` is always the
  first-named side, and the form states the direction in plain German
  ("Zalvia ist Elternteil von Brend") with a "Richtung tauschen" button.

**Derived family links** (`src/lib/relationships.js`) are computed from the
parent/child chain at read time and never stored: Großeltern, Enkel, Geschwister
that merely share a parent, Tante/Onkel, Nichte/Neffe, Cousine/Cousin,
Schwager/Schwägerin, Schwiegereltern, Schwiegerkind. They are shown distinctly —
dashed edges in the graph, dashed chips under "Abgeleitet aus der Abstammung" on
the card — and a pair that carries an entered family relationship is never also
reported as derived.

**Uncertain / secret:** a relationship can be flagged `unsicher / geheim` (an
unrevealed parentage, say). It lives in the notes without being asserted as
fact; hiding uncertain relationships in the overview also hides what follows
from them, and a derived link that only exists because of a secret row is marked
as uncertain too.

**Per character** (block on the character card): the immediate family (Eltern /
Partner + Geschwister / Kinder) as a small tree, every other connection grouped
by type with its note, book range and flags, the derived relatives, and add /
edit / remove with a searchable selector over **all** characters (independent of
the cards view's subtab).

**Overview** (nav tab **Beziehungen**): a graph of the whole cast — portrait
thumbnail or initials per node, provisional names in amber, edges labelled by
type with an arrow for directional ones. Filters: relationship types, subtab
group (Hauptliste / Randfiguren / Pantheon), book appearance (characters without
appearance data are never hidden), derived on/off, uncertain on/off. **"nur
Familie"** switches to a proper family tree: generations top to bottom
(longest-path depth over the parent edges), children under their parents,
spouses side by side, parent edges drawn as elbows. Drag to pan, wheel to zoom,
"Ansicht einpassen" to reset; clicking a node opens that character's card, and
the small cross on a node isolates its neighbourhood (1–3 steps). The graph pane
is **lazily loaded** — the layouts are hand-written (no graph library), so
nothing heavy is pulled into the start-up bundle.

**Integrity:** no self-relationships (the selector never offers the character
itself; a CHECK constraint backs it in Postgres), no duplicate identical
relationships (symmetric types in either direction), a warning before creating a
parent/child cycle or the contradicting reverse of a directional fact, and
deleting a character removes its relationships (both backends cascade).
Relationships are part of the recoverable world JSON.

### Namenspool (Namen → Namenspool)

A per-project reservoir of names for minor and background characters, in the
second subtab of the **Namen** view (the first one, "Offene Namen", is the
unresolved/ambiguous/provisional list described above).

- **Import:** "Ilema-Namenspool importieren" loads the bundled registry
  (`seed/ilema-namenspool.json`, 210 names, lazily fetched — never part of the
  start-up bundle) into the **active project only**; "Eigene JSON-Datei …"
  imports any file in the same shape (`{ collision_prefixes: [], names: [{name,
  region, gender, category, tags}] }`, or a bare array of names). Each entry's
  region is matched to a **region card by name** (case-insensitive); without a
  match the region stays as free text (e.g. "Porsiran (Hauptstadt)"). The import
  is **idempotent**: a name already in this project's pool for the same region
  is skipped, so re-importing never duplicates — including after the region card
  is created later. The report says how many were imported and skipped.
- **Used names are derived, never stored.** A pool name counts as used when a
  character card in the project carries it as its **name or alias**
  (case-insensitively). Used names are hidden by default; "auch verwendete
  anzeigen" lists them greyed out with a chip linking to the character. Deleting
  the character returns the name to the pool by itself.
- **Browsing:** filters for region, gender, category and role tag plus a text
  search over name/region/category/tags/notes, and a "Zufällig" button that
  picks a random **unused, not-hidden** name matching the current filters.
- **Collision warnings:** names starting with a protected prefix (the main
  cast's name beginnings — seeded from the file's `collision_prefixes` on the
  first import, then editable per project under "Geschützte Namensanfänge") get
  a warning badge. The check runs **live** against that list, so editing it
  updates every warning at once. It warns, never blocks.
- **"Als Figur anlegen"** creates a character card prefilled with the name,
  `role = Randfigur`, Herkunft = the matched region card (or the free text), and
  Geschlecht in `card.sex` for männlich/weiblich ("neutral" means the name works
  either way, so it is left for the author), then opens the card. The name then
  counts as used automatically.
- **Manual management:** add names by hand (name, region card or free text,
  gender, category, role tags, notes), edit them inline, hide one so it is never
  suggested again ("auch ausgeblendete anzeigen" brings it back), or delete it.
- The pool syncs like every other table (local-first: IndexedDB first, pushed to
  Supabase in the background) and is part of the recoverable JSON backup.

### Events (Ereignisse)

A new **Ereignisse** view (create / edit / delete event cards): `title`, `book`
+ `story_order` (timeline position), a **place** selector, an **involved
characters** multi-selector (both over existing cards, with inline create-stub),
`description`, and `notes`. The chapter metadata panel gains an **"Ereignisse in
diesem Kapitel"** multi-select; selecting an event adds the chapter to that
event's `card.chapter_ids`, linking chapters and events **both ways**. Run
`supabase/migrations/0003_events_card.sql` once (adds the `card` jsonb column).

### Titel (character epithets)

Character cards carry a **"Titel"** list (`card.titles` in the card jsonb — no
migration), for the epithets gods and rulers collect. The **first title is the
primary one**; reorder by dragging or with the up/down arrows (those also work
by keyboard and touch).

- **Beneath the name**, smaller and muted, wherever a character name appears:
  Figuren list entries and the card header, "Figuren im Kapitel" (also in the
  mobile drawer) and the metadata lists, the `#` autocomplete, relationship
  graph nodes (once zoomed in — at overview zoom it would clutter) and the
  per-character relationship view. The `#Name` hover preview shows **all**
  titles, primary first. On the map the titles go into the token tooltip only,
  never permanently onto the map. Long titles are cut with an ellipsis; the full
  text is in the hover title.
- **Search:** the Figuren search, the character selectors (metadata / Figuren
  im Kapitel) and the `#` autocomplete match titles too and show the hit as
  "Varlea — <Titel>". Picking it inserts the character's **name**: titles are
  never link targets in the prose (they usually contain spaces) — for a link,
  add a short form as an alias.
- **Exports:** `world-data.json` (`titles` per character, besides `card.titles`),
  the character-card PDF (primary title under the name, the others below) and
  the book PDF's chapter info pages ("Varlea (Herrin der Stürme)").

### Chronik (in-universe timeline)

Dated world history, relative to the story: `year_offset` counts whole years
from the **start of Book 1 (Jahr 0)**; negative = before. Later books begin at
offsets set under "Buchanfänge auf der Zeitachse" (Book 1 is fixed at 0).

- **Honest fuzzy dating** (`src/lib/chronik.js`): *exakt* "312 Jahre vor Buch
  1", *ungefähr* "~200 Jahre vor Buch 1", *aufs Jahrzehnt* "um 250 Jahre vor
  Buch 1 (aufs Jahrzehnt)", *aufs Jahrhundert* "im 3. Jahrhundert vor Buch 1";
  compact forms "-312 Jahre", "Jahr 0", "+4 Jahre". Spans add their length
  ("12 Jahre lang (bis -300 Jahre)").
- **One source of truth:** an entry can link an existing event instead of
  copying it — title, description, involved characters and place then come from
  the event. Entries without an event hold history that never appears in a
  chapter. If the event is deleted, the entry keeps its dating (and the event's
  last title as a fallback label).
- **Two scales**, because deep history must not squash the trilogy's own years:
  *Übersicht* is a symmetric logarithmic axis (1, 10, 100, 1000 years from Book
  1 equally far apart); *Erzählzeit* is linear over the story's years, counting
  earlier/later entries at the edges. Points are markers, spans bars, eras
  bands (all entries sharing an era label), fuzzy dates show their uncertainty,
  hidden entries are dashed; Jahr 0 and every placed book start are marked.
- Below the axis, the **chronological list** with readable offsets and the book
  starts as milestones. **Filters:** Epoche, Figur, Ort, Region (a place inside
  the region counts too), Sichtbarkeit (öffentlich bekannt / verborgen). Click
  an entry (axis or list) to edit it; linked characters, places, regions and
  events open on click.
- Synced like every other table and part of `world-data.json`
  (`timeline_entries`; book offsets in `project.settings`).

### Schreiben: Metadaten, Figuren im Kapitel, anwesend vs. erwähnt

**The writing column never shrinks for a side panel.** `ChapterView` measures
the space next to the editor and picks a layout (`src/components/chapterLayout.js`):

- **nebeneinander** — room for the 42rem column plus both panels: *Kapitel-
  Metadaten* and *Figuren im Kapitel* sit side by side;
- **Tabs** — room for the column plus one panel: both share one sidebar with
  the tabs "Metadaten | Figuren" (collapsible);
- **Drawer** — not even that (phones in portrait, narrow windows): both live in
  a bottom sheet with the same two tabs, opened from the "Metadaten" /
  "Figuren" buttons in the chapter toolbar. It is **closed by default** (never
  reopened by a reload), dismissible by tapping outside, Escape, × or a swipe
  down, scrolls inside itself, docks above the on-screen keyboard and never
  takes more than ~70% of the visible height.

Which panels are shown, and the last tab, are remembered per device
(`localStorage`).

**Figuren im Kapitel** lists every character linked to the chapter, grouped
*Anwesend* / *Erwähnt*: portrait, name (provisional styling), role and the
derived status for the active book; expanded, the continuity fields — Alter,
Spezies, Größe, wiederkehrende Beschreibungen, Angewohnheiten, Aliase (with the
duplicate-alias warning) — editable in place. Quick edits are serialised per
character in the store, so two fast edits never undo each other. "Karte öffnen"
jumps to the full card; characters are added from the same searchable selector
as the metadata (incl. inline stub-create), as anwesend or erwähnt.

**"erwähnt" is a presence type, not a life status** (lebt/stirbt/tot/unbekannt
stay untouched):

- *Chapter:* each linked character is `anwesend` or `erwaehnt`
  (`character_locations.presence`). One click switches; switching to erwähnt
  clears the start/end place, and a mentioned row never gets a place. The map
  timeline, journeys/routes and the carry-forward prefill all skip mentioned
  rows (even a stale place on one is ignored), so a mention never yields a map
  token or a route segment. The per-chapter PDF info page lists "Figuren
  (anwesend)" with their way and "Erwähnt" separately; the Markdown frontmatter
  gains `characters_mentioned`.
- *Book:* each book row on the character card is "tritt auf" or "nur erwähnt"
  (`card.books` / `card.books_mentioned`, kept disjoint). The Figuren book filter
  has "Auch „nur erwähnt“ in diesem Buch" to include or exclude them.
- *Assist (suggestion only):* a `#Name` in the chapter text that resolves to a
  character not linked to the chapter (aliases and genitive forms included)
  shows up in the Figuren panel — "Im Text erwähnt, nicht verknüpft —
  hinzufügen?" — with "als erwähnt" / "als anwesend". Nothing is linked
  automatically.

### Editor formatting + Profile

- **Bold / italic:** the editor has a small toolbar (B / I) plus **Strg/Cmd+B**
  (`**bold**`) and **Strg/Cmd+I** (`*italic*`) shortcuts that wrap — and unwrap —
  the current selection; the preview renders both.
- **Profile tab** (account menu, top-right): change your password (Supabase
  `updateUser`, with new-password + confirm and clear success/error feedback)
  and a **"Steuerung & Syntax"** reference guide covering headings, bold, italic,
  blockquotes, lists, links, code, and `#Name` card links (incl. the resolved /
  provisional / unresolved states).
- **German spellcheck:** the writing area is `lang="de"` with `spellcheck` on, so
  the **browser's own** German dictionary underlines typos. Purely local — no
  service, no API, no grammar checking, nothing leaves the device. A `<textarea>`
  can only be checked as a whole, so invented names cannot be excluded per word
  (that exists only for `contenteditable`, which would cost the caret-follow,
  the `#` popup anchoring and the guillemet substitution). Two escape hatches:
  add a name to the browser dictionary (right-click → "Zum Wörterbuch
  hinzufügen"), or switch the check off in the Profil tab (per device,
  `localStorage`; default on). The preview pane is never checked.
- **Icons:** all UI icons are [lucide-react](https://lucide.dev) SVGs — the app
  uses no emoji.

### Export (Export tab)

Turns the active project into downloadable files. **No SQL needed.**

**Recoverable backup — ZIP (the important part).** "ZIP exportieren" downloads
`<project>_backup.zip`:

```
<Project>/
  README.txt                         explains the bundle
  world-data.json                    full project snapshot (authoritative)
  chapters/
    01_<Book>/01_<Chapter>.md        one Markdown per chapter (book/number order)
    01_<Book>/02_<Chapter>.md
    Ohne-Buch/…                       chapters with no book
  manuscript.md                      whole manuscript compiled in book order
  portraits/<name>-<id>.<ext>        fetched copies of character portraits
```

- Each chapter `.md` has YAML frontmatter (id, title, book, book_id, number,
  status, pov, summary, characters_present, places_present) + the verbatim body.
- `world-data.json` contains project + books, **chapters (with body)**,
  characters, places, events, character_locations, and lexicon (if present). It
  is the authoritative rebuild source; the `.md` files are the readable mirror.
  A rebuild = read `world-data.json` (everything) and re-upload `portraits/*`
  (each character carries both `card.portrait_path` and the bundle-relative
  `portrait_file`).

**PDF (readability only).** Whole manuscript, a single chapter, or a
character/place card (one page, portrait + details + narrative) as cleanly
typeset PDFs. `#Name` references render as plain styled text. The UI states
plainly that **Markdown/JSON is the recoverable backup and PDF is for reading.**

**Portraits.** Exports fetch the actual image bytes (via the same signed
URL / object URL the app uses) and place them under `portraits/` — the bundle is
self-contained. If a portrait can't be fetched, the ZIP still completes and a
visible warning lists it; the JSON keeps the reference so nothing is lost
silently.

**Reusable for Drive (later).** The engine core,
`buildRecoverableBundle()` (`src/lib/export/bundle.js`), returns an in-memory
file list `[{ path, bytes, mime }]`. `bundleToZip()` turns it into a ZIP today;
the upcoming Google Drive integration can iterate the **same** list and upload
each file — no rework. The ZIP writer (fflate) and `html-to-pdfmake` are
dynamically imported on demand. The heavy PDF engine (`pdfmake` ~1.3 MB +
fonts ~855 kB) is imported via Vite `?url` and injected as a `<script>` only on
the **first PDF export** — so it is a plain static asset (not part of the JS
bundle), never loads on app startup, and is excluded from the service-worker
precache (`workbox.globIgnores`), then cached on first use so offline PDF still
works. Markdown/JSON export never touches it.

### Google Drive backup (per-user, opt-in)

In **Profil → Google Drive Backup**. **Off by default** — if a user never
connects, no backup code runs and Supabase stays the sole source of truth.

- **Connect flow.** "Mit Google Drive verbinden" uses Google Identity Services
  (browser token flow) requesting **only** the least-privilege `drive.file`
  scope (the app can see/manage only files it creates). At the consent prompt the
  user picks **which Google account** — that account's Drive is used. The opt-in
  flag is saved to `drive_backup` (per user, RLS). Only the public Client ID
  (`VITE_GOOGLE_CLIENT_ID`) is in client code — no client secret.
- **What's written & where.** Reuses the export engine: the recoverable bundle
  for the **active project** (per-chapter Markdown + `world-data.json` +
  character portraits) is pushed to `SmartWriting Backups/<project>/` in the
  user's Drive, mirroring the bundle's folder structure.
- **No duplicates.** The root folder, the per-project subfolder, and every file
  ID are stored in `drive_backup.links`; repeat backups **update the same files**
  (Drive `PATCH`) instead of creating new ones. If a stored file/folder is gone
  (e.g. the user switched accounts), it's recreated.
- **Auto + manual.** A debounced timer backs up after changes while connected
  and the token is valid; "Jetzt sichern" backs up on demand. The UI shows the
  last-backup time and in-progress / success / error / token-expired states.
- **Tokens & expiry.** Access tokens are short-lived and kept **in memory only**
  (never persisted). On expiry, a silent refresh is attempted; if it can't, the
  UI shows **"Sitzung abgelaufen — Erneut verbinden"** rather than failing
  silently or implying permanent unattended backup. "Trennen" revokes the token
  and clears the opt-in flag.
- **Per-user isolation.** `drive_backup` is RLS-scoped to `user_id = auth.uid()`
  — one user's Drive linkage is never visible or usable by another (verified
  against Postgres with two users).

## Running without a backend (dev)

Set `VITE_DATA_BACKEND=local` to run entirely against IndexedDB with no network
and no auth gate — useful for offline development and UI testing. The default
(unset, or `supabase`) is the online-first Supabase backend with the auth gate.
Both use the identical repository interface.

## What each part does

| Area | File(s) | Role |
|------|---------|------|
| **Supabase client** | `src/data/supabaseClient.js` | Single client from `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`. Anon key only. |
| **Auth** | `src/auth/AuthProvider.jsx`, `src/components/AuthScreen.jsx` | Email/password auth, session persistence, logout, error surfacing; gates the whole app. |
| **DB migration** | `supabase/migrations/0001_init.sql` | Tables + `updated_at` triggers + RLS policies. Run manually in Supabase. |
| **Storage migration** | `supabase/migrations/0002_character_portraits_storage.sql` | Private `character-portraits` bucket + user-scoped `storage.objects` policies. Run manually. |
| **Events migration** | `supabase/migrations/0003_events_card.sql` | Adds `card jsonb` to the existing `events` table. Run manually. |
| **Drive migration** | `supabase/migrations/0004_drive_backup.sql` | Per-user `drive_backup` table (opt-in flag + Drive folder/file IDs, no tokens) with RLS. Run manually if using Drive backup. |
| **Drive backup** | `src/drive/DriveProvider.jsx`, `src/lib/drive/*` | Per-user opt-in Google Drive backup: GIS token flow (`drive.file`), REST upload/update, reuses the export bundle. Connect/disconnect + status live in Profile. |
| **Data-access interface** | `src/data/repository.js` | The single contract the UI talks to. Selects Supabase (default) or the `local` IndexedDB backend via `VITE_DATA_BACKEND`; the **one swap point**. |
| **Supabase implementation** | `src/data/supabaseRepository.js` | Implements the contract against Supabase: reads scoped to the active project, writes set `user_id` + `project_id`. |
| **Local implementation** | `src/data/localRepository.js`, `src/data/db.js` | IndexedDB implementation of the same contract — the `local` dev backend / future offline reconciliation. |
| **Data shapes** | `src/data/types.js` | Record factories / status enums + Phase 2 vocabularies (`CHARACTER_ROLES`, `CHARACTER_LIFE_STATUSES`). |
| **App store** | `src/state/store.jsx` | React context over the repository: loads the active project's data, exposes CRUD (incl. `updateCharacter`/`updatePlace`), tracks a global **error** + in-flight **saving** indicator. |
| **Project shell** | `src/components/ProjectSwitcher.jsx` | Create / rename / delete projects; switching scopes the whole UI. |
| **Books → Chapters tree** | `src/components/Sidebar.jsx` | Per-project sidebar tree; create/rename/delete; click to open instantly. |
| **Editor** | `src/components/Editor.jsx`, `src/components/ChapterView.jsx` | Distraction-light Markdown editor with `#Name` autocomplete and a bold/italic toolbar (+ Cmd/Ctrl+B/I); toggleable preview that renders resolved/provisional/unresolved links + hover card preview; debounced save. |
| **Profile** | `src/components/ProfileView.jsx` | Change-password form (Supabase `updateUser`) + a controls & Markdown/`#Name` syntax reference. |
| **Export** | `src/components/ExportView.jsx`, `src/lib/export/*` | Recoverable ZIP (Markdown + JSON + portraits) and readable PDFs. `bundle.js` is the reusable engine core (file list → ZIP / future Drive); `pdf.js` loads pdfmake on demand (`?url` + script injection) only on first PDF export. |
| **Icons** | `lucide-react` | All UI icons are lucide SVGs (no emoji anywhere). |
| **#-link engine** | `src/lib/hashlinks.js`, `src/lib/caret.js` | Token parsing/resolution, marked inline extension, rename detect/replace; caret coordinates for the autocomplete. |
| **Cards views** | `src/components/CardsView.jsx`, `CharactersView.jsx`, `PlacesView.jsx`, `cardConfig.js` | Generic card list+editor driven by per-type field config; provisional badge, name-finalization filter, autosave, rename-reference prompt. Character config adds portrait + physical fields. |
| **Events view** | `src/components/EventsView.jsx` | Event cards: title, book, story_order, place + involved-character selectors, description/notes, linked-chapter chips. |
| **Names view** | `src/components/NamesView.jsx` | Project-wide unresolved + provisional `#reference` list, linking to chapters/cards. |
| **Card preview** | `src/components/CardPreview.jsx` | Compact hover/tap preview for a resolved `#link`. |
| **Portrait** | `src/components/PortraitField.jsx`, `src/lib/image.js` | Upload/preview/replace/remove with loading+error states; downscales/compresses before upload; persists only the storage path. |
| **List field** | `src/components/ListField.jsx` | Repeatable short-entry list (recurring descriptors). |
| **Card selectors** | `src/components/AddCombo.jsx` | Searchable add control (pick existing / create stub inline) used by the metadata panel and events. |
| **Metadata panel** | `src/components/MetadataPanel.jsx` | Per-chapter status, POV, summary; characters & places **selected** from cards (ids), per-character location → `character_locations`. |
| **PWA** | `vite.config.js`, `scripts/gen-icons.mjs`, `public/favicon.svg` | `vite-plugin-pwa` manifest + Workbox service worker; generated icons. |

## Data model notes

`character_locations` is the timeline backbone. A row means:

- `character_id` set, `place_id` null → character present, location not yet set
- `character_id` set, `place_id` set → character present at a place
- `character_id` null, `place_id` set → place present in the chapter (no character bound)

Books live in `projects.settings.books` (jsonb); chapters reference a book id.

## Security

- Only the **anon key** is used in the client; **no service_role key** is
  referenced anywhere in the codebase (verified by grep).
- RLS is the enforced boundary (see above).
- `.env.local` is gitignored; only `.env.example` (placeholders) is committed.

## Praemali-Wörterbuch (top bar → Praemali → Wörterbuch)

The top-bar **Praemali** button opens a workspace with two tabs:
**Wörterbuch** and **Übersetzer**. The Übersetzer is a placeholder ("Kommt
später") until it is rebuilt on the project's Wörterbuch; until then a button
there opens the earlier tools (sentence builder, phrase library — see the
"Praemali translator" section below), so no saved phrase is hidden.

The Wörterbuch is the per-project `lexicon` table (local-first: IndexedDB store
`lexicon`, synced like every other table, included in `world-data.json`, the
ZIP export and the Drive backup). Dictionary content stays English as in the
sources; labels are German.

- **One search over everything:** headwords, every form, roots (`nkt`,
  `N-K-T`, `n k t` and `shmn` / `SH-M-N` all find the root), English (and
  German) meanings, names built on the root, and — with **auch Notizen** — the
  notes. A result shows *what* matched: the matching form with its meaning,
  template and register, not just the root. An exact sense ranks first
  ("light" → *nokt*).
- **Filters:** Art, Bereich, Quelle, Register (sakral / gemein).
- **Lists:** Wurzeln (+ Komposita), Funktionswörter (grouped by category with
  German headings), Begriffe (grouped by domain), Phrasen (phrase · Glossierung
  · Übersetzung).
- **Root detail:** gloss, domain, source, provenance badges, the forms table
  ordered by template (Grundnomen, Täter, Abstraktum, Ort/Werkzeug, Adjektiv,
  Perfektiv, Imperfektiv, Kausativ, Intensiv, Reziprok, Plural, sonstige) with
  register badges, notes rendered as Markdown, and `name_links` as links to the
  matching character / place / region (matched by name or alias; unmatched
  names stay plain). Dictionary forms the source gives *without* a template are
  placed by their recognised shape (shown in italics with a dotted underline —
  the stored data is not changed; the recogniser agrees with every
  source-labelled form). Irregular forms stay under *sonstige*.
- **Editing:** create / edit / delete entries; edit, add and delete single
  forms inline. Adding a root warns when the same consonant root already
  exists (any spelling: `nkt` = `N-K-T`) — a warning, not a block. Every edit
  stamps `app_edited_at`; an imported entry whose content differs from what
  the import wrote shows **in der App geändert**.
- **Global Suche** lists Wörterbuch hits (form + meaning); a click opens the
  entry.

## Seed import (reusable)

`src/lib/seedImport.js` (pure) + `src/components/SeedImportDialog.jsx` import a
JSON seed from `seed/ilema/` into the **active project**, keyed by each record's
stable key (see `seed/ilema/README.md`). Sources are registered in
`src/lib/seedSources.js` (adapter + lazy loader — the seed JSON is only
downloaded when a preview is opened). Open it from the Wörterbuch (**Aus Quelle
importieren …**) or **Export → Quellen-Import**.

Each imported row remembers `seed_file`, `seed_version`, `seed_key`,
`seed_hash` (hash of the seed record as imported) and `import_hash` (hash of
the row content as the import wrote it). There is always a **preview** first —
neu / geändert / unverändert / Konflikt / nicht mehr in der Quelle, with counts
and expandable lists — and nothing is written until you confirm.

Re-import rules:
- **a)** seed record unchanged since the last import → skipped.
- **b)** seed changed, entry not edited in the app → updated.
- **c)** seed changed **and** entry edited in the app → **Konflikt**: both
  versions side by side (only the differing fields), and you choose per
  record: *Meine behalten* / *Neue übernehmen* / *Überspringen* (undecided =
  skipped and asked again next time). After *Meine behalten* the same seed
  asks nothing again; a later seed change asks again. A hand-made root with the
  same consonants as a seed root is also a conflict (never duplicated, never
  silently overwritten).
- **d)** entries from this file that are missing from the new seed are **never
  deleted automatically**: they are listed as *nicht mehr in der Quelle*
  (default *Behalten*; *Löschen* only if you pick it).

Every confirmed import is logged in `seed_imports` (time, file, version,
counts) — shown in the dialog and under Export → Quellen-Import. The writes go
through the normal local store, so they are queued and synced like any edit.
Updates from the conlang chat get in by replacing the file in `seed/ilema/`
(bump its `version`) and running the import again.

Tests: `npm run test:seedimport`, `npm run test:woerterbuch`.

## Seed merge: Orte & Pantheon (Export → Quellen-Import)

`seed/ilema/ilema-orte.json` and `ilema-pantheon.json` are merged into the
project's EXISTING data in one preview (`src/lib/seedMerge.js` — generic rules,
`src/lib/ilemaMerge.js` — the Ilema mapping, `SeedMergeDialog.jsx`). Nothing is
written before you confirm; the preview shows per section neu / ergänzt /
unverändert / Konflikt.

- **Matching:** by provenance first, else by name OR alias (case-insensitive).
  One match → merge into it; none → new record; several (e.g. separate
  "Valkorin" and "Bambam" cards) → Konflikt: pick the target or skip. A card
  already fed by another record of the same file is a Konflikt too.
- **Fill only empty fields.** Your values are never overwritten — the preview
  lists them as "bleibt deins". Long seed text goes into the notes as one
  marked block (`[Aus dem Ortsregister:]` … `[Ende Ortsregister]`,
  `[Aus dem Pantheon-Dokument:]` … `[Ende Pantheon-Dokument]`); a re-import
  updates that block in place and never touches your notes around it.
- **Aliases** are merged as a union and never removed (an imported alias you
  deleted is not re-added).
- **Re-import:** per field the import remembers what it wrote. An imported
  value you did not touch follows seed changes; one you edited is kept, and if
  the seed changed it too you choose (Meine behalten / Neue übernehmen). A
  field you emptied stays empty. Unchanged records are skipped; records gone
  from the seed are listed, never deleted. Each confirm logs one
  `seed_imports` row per file with per-section counts.

Mapping:
- **Regionen** (Agrinal, Adneroth, Dwenrih, Rumatia, Wanilomnir): matched by
  name; empty description ← meaning — compass + notes; missing ones are created
  (no map cells).
- **Orte** (51): place_type, region (by name; the capital, Praema, Ilema and
  realms without a region stay empty), aliases (incl. ancient forms like
  "Satri Lamral" and the seed name when your card is called otherwise),
  Sprachform ← meaning, Kurzbeschreibung ← meaning — location, etymology →
  notes block. New places get no coordinates (map: "Nicht auf der Karte").
- **Gottheiten** (18): role Gottheit (only if your role field is empty — a
  Mortius you made Antagonist stays Antagonist and in the Hauptliste),
  Geschlecht ← presents_as, Sprachform ← root — meaning, aliases; group, domain,
  suffix, pair partner and notes → notes block. Titles, per-book status and
  book appearances are never written.
- **Beziehungen** (8): created when missing (same pair + type, either direction
  for symmetric types); existing relationships are never changed.
- **Praemali-Kapiteltitel:** new chapter metadata field *Praemali-Titel* (+
  etymology). Matched to Book 1 chapters by the GERMAN title, not the number (a
  Prolog shifts numbering). Titles without a matching chapter are listed: assign
  one by hand, or keep it for later (asked again next import). A chapter that
  already holds another register title cannot be picked.
- New names and aliases resolve in `#` autocomplete and Offene Namen at once.

Tests: `npm run test:seedmerge`.

## Wissen (library)

Nav **Wissen**: the project's reference documents (`lore_docs`), grouped by
category (Sprache, Welt, Kultur, plus your own — the category order lives in
`projects.settings.loreCategories`). The reading view renders GitHub-flavoured
Markdown (tables scroll inside the page, blockquotes, nested lists, IPA) at the
same fixed width as the writing column, with a table of contents and jump links
(collapsible on phones). **Bearbeiten** is a Markdown editor with autosave
(debounced, "speichert … / gespeichert", saved on leave) plus a preview. New
documents and categories, reorder (arrows; not counted as an edit), delete with
confirmation. Documents appear in the global **Suche** with snippets (a click
jumps to the heading above the match), in the ZIP export as
`wissen/<kategorie>/<slug>.md` (front matter + body), in `world-data.json` and
in the Drive backup.

Import: **Export → Quellen-Import → Wissen** (or the icon in the view) reads the
ten `seed/ilema/bibliothek/*.md` files (YAML front matter: title, slug,
category, source, source_version), keyed by slug. The folder has no version
number, so a short content hash stands in for it. A changed seed document you
edited in the app is a Konflikt with a side-by-side line diff (unchanged
stretches collapsed).

## Sternbilder (night sky)

Nav **Sternbilder**: the whole sky as SVG from the data — `constellations`
(12; code stars at `(anchor.x + cumulative gaps, anchor.y − height)`, sky units,
origin top-left, y downward), `sky_stars` (one row per lesser star: 950 unnamed
soul stars + Edda and Petran) and `sky_chart` (size + code rules).

**The brightness scale** (`src/lib/sky/brightness.js`, the ONE function used by
rendering, import and editing): code stars core 2.43 / opacity 1 / #fff7e6 /
strong glow; anchors 1.21 / 0.75 / #b8c4eb / no glow; lesser dim tier
0.00–0.45 → core 0.32–1.02, opacity 0.25–0.80, #c9d4ef; the band 0.45–0.55 (the
anchor level) is never produced; bright tier 0.55–0.90 → core 1.45–2.10,
opacity 0.85–1.0, #ffe8c2 with a soft glow that stays smaller than a code
star's; nothing above 0.90. Seed soul stars map back from their diameter and
opacity (all land in the dim tier); Edda & Petran (core 1.92) land at 0.803.

- **Ansehen** (never edits): Nacht / Tag (by day only lesser stars ≥ 0.40 stay,
  faintly; constellations stay readable in their colours), labels, anchors
  circled, pair brackets, star names; pan (drag), zoom (wheel / pinch / buttons).
- **Bearbeiten**: click empty sky → new dim star; click a star → panel with
  name, linked characters (searchable, several), notes, the brightness slider
  (skips the anchor band, stops at 0.90), delete with confirmation; drag to
  move. Warnings never block: within 3 units of a code star; a bright star
  inside a constellation's area. Undo (button / Ctrl+Z) for create, move,
  delete, brightness. Code stars and anchors only change in the constellation
  detail.
- **Constellation detail** (click a constellation or its label): measuring grid
  (A–Z at 2-unit steps, anchor on the baseline), decoded name with ✓, editable
  gaps, "Höhen aus Namen berechnen", anchor position, link to the god's card.
- **Benannte Sterne**: searchable list (by star or linked character); a click
  centres and highlights. On character cards: **Familiensterne** (constellation
  selector, also a filter in the sky view) and **Sterne am Himmel** with "Am
  Himmel zeigen".

Import: **Export → Quellen-Import → Sternbilder** reads
`seed/ilema/ilema-sternbilder.json` (keys: god / `soul:<i>` / `extra:<i>` /
`chart`). The Familiensterne prefill comes from the seed's canon line "Amrex's
family stars lie in Fire": if an Amrex card exists and its field is empty, the
preview offers Nargea (Feuer). Constellations link to the god's card when one
exists; the Edda star links to an "Edda" card. Constellations, all sky stars and
the chart are in the export JSON and the Drive backup.

Tests: `npm run test:sky`, `npm run test:library`.

## Praemali translator — lexicon merge architecture

The Praemali dictionary/builder is **data-driven**: the base lexicon
(`src/data/praemali_lexicon_v2.json`, 124 roots + grammar rules) is bundled as
a static asset and is the single source of truth. No Praemali word is
hardcoded in components; the assembly engine (`src/lib/praemali/engine.js`)
derives word order, copula, negation scope, register restrictions, plurals,
comparison and the construct state from the JSON's `grammar_rules`.

User additions live in a **separate layer**: `custom_lexicon_entries` rows
(Supabase table, RLS user-scoped, mirrored in IndexedDB through the standard
offline sync queue). `payload` has the same shape as the matching base entry.
At runtime `mergeLexicon(base, customEntries)` combines the two:

- `override` entries **replace** a base root by its `payload.root` key
  (`payload.kind: 'root'`), or remember a per-word noun-class choice
  (`payload.kind: 'noun_class'`).
- `root` / `function_word` / `named_entity` entries **append**.
- Soft-deleted entries (`deleted_at`) are excluded; deletes sync as plain row
  updates.

Search indexes (EN → forms, DE → forms, Praemali form → root/meanings) are
rebuilt at merge time and memoized (`useLexicon()`); the merge re-runs only
when custom entries change.

**Shipping a new base lexicon version safely:** replace
`src/data/praemali_lexicon_v2.json` with the new file and deploy — nothing
else. User additions are never stored inside the base asset, so a base update
cannot overwrite or lose them; the next merge simply layers the same custom
entries over the new base (overrides keep shadowing their root key; appended
roots keep appending). If a new base version adopts a word the author had
added as a custom root, the entry becomes redundant and can be deleted in the
"Add word" view (custom entries are also exportable there as JSON, to feed
additions back into the master lexicon file maintained outside the app).
Before shipping, run `npm run test:praemali` — it verifies the canonical
reference sentences against the new JSON and the merge-layer guarantees.
`npm run test:hashlinks` covers `#Name` resolution (names, aliases, German
genitive forms, ambiguity) and rename safety. `npm run test:namepool` covers the
Namenspool: live "used" derivation, region matching, collision warnings, the
filters/random pick, and the idempotent import of the real seed registry.
`npm run test:relations` covers relationships: symmetric vs directional
inverses, derived family links, the integrity rules, the graph filters and both
layouts. `npm run test:presence` covers anwesend vs. erwähnt: map tokens,
carry-forward and journeys, the PDF info page and Markdown export, the book
filter, the text-mention assist and the panel layout rule. `npm run
test:chronik` covers the Chronik: honest fuzzy dating, the event link, filters,
era bands, book starts, both scales and the world-JSON export. `npm run
test:titles` covers character titles: the list helpers, search matching,
reorder, the exports, and that a title is never a link target.

## Not yet built (later phases, per SPEC)

Offline/local-first reconciliation, 3D map, the translator, chapter versioning,
and the compile view. Google Drive backup (per-user, opt-in) is done — see
"Google Drive backup" above. In-text `#Name` linking, the project-wide Names
view, and events-as-cards are also done; the editor links render in the
**preview pane** (the writing surface stays a fast plain textarea).
