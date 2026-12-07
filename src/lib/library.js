// WISSEN — the per-project library of reference documents (lore_docs).
// Front matter, Markdown rendering with heading anchors + table of contents,
// grouping by category, search snippets, export files, and the seed adapter
// for seed/ilema/bibliothek/*.md. Document content stays English.
import { Marked } from 'marked'
import { hashString } from './seedImport.js'

export const DEFAULT_CATEGORIES = ['Sprache', 'Welt', 'Kultur']

// --- front matter ---------------------------------------------------------------

// Minimal YAML front matter: `key: value` lines, values optionally quoted.
export function parseFrontMatter(text) {
  const src = String(text ?? '').replace(/^﻿/, '')
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return { data: {}, body: src }
  const data = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/)
    if (!kv) continue
    let v = kv[2].trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1).replace(/\\"/g, '"')
    }
    data[kv[1]] = v
  }
  return { data, body: src.slice(m[0].length) }
}

const q = (v) => `"${String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
export function toFrontMatterDoc(doc) {
  return [
    '---',
    `title: ${q(doc.title)}`,
    `slug: ${doc.slug || ''}`,
    `category: ${doc.category || ''}`,
    `source: ${q(doc.source)}`,
    `source_version: ${q(doc.source_version)}`,
    '---',
    '',
    String(doc.body ?? '').replace(/\s+$/, ''),
    '',
  ].join('\n')
}

// --- slugs + rendering ---------------------------------------------------------------

export function slugify(text) {
  return (
    String(text ?? '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ß/g, 'ss')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'abschnitt'
  )
}

// Headings with unique ids (same ids the renderer writes): [{ level, text, id }].
const stripInline = (s) => String(s).replace(/[*_`~]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim()
export function headingsOf(body) {
  const tokens = new Marked({ gfm: true }).lexer(String(body ?? ''))
  const used = new Map()
  const out = []
  for (const t of tokens) {
    if (t.type !== 'heading') continue
    const text = stripInline(t.text)
    const base = slugify(text)
    const n = used.get(base) || 0
    used.set(base, n + 1)
    out.push({ level: t.depth, text, id: n ? `${base}-${n}` : base })
  }
  return out
}

const escapeHtml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// GitHub-flavoured Markdown (tables, blockquotes, nested lists …) with heading
// anchors; tables are wrapped so a wide one scrolls instead of widening the page.
// Raw HTML in a document is shown as text.
export function renderDoc(body) {
  const toc = headingsOf(body)
  let i = 0
  const md = new Marked({ gfm: true, breaks: false })
  md.use({
    renderer: {
      heading(text, level) {
        const h = toc[i++]
        const id = h ? h.id : slugify(text)
        return `<h${level} id="${id}"><a class="doc-anchor" href="#${id}" aria-hidden="true">#</a>${text}</h${level}>\n`
      },
      html(html) {
        return escapeHtml(typeof html === 'string' ? html : html?.text || '')
      },
      table(header, body) {
        return `<div class="doc-table-wrap"><table><thead>${header}</thead><tbody>${body}</tbody></table></div>\n`
      },
    },
  })
  return { html: md.parse(String(body ?? '')), toc }
}

// --- grouping + ordering ------------------------------------------------------------

// Categories in the project's order (settings list), then any others A–Z;
// docs by sort_order, then title. → [{ category, docs }]
export function groupDocs(docs = [], categoryOrder = DEFAULT_CATEGORIES) {
  const cats = [...categoryOrder]
  for (const d of docs) if (d.category && !cats.includes(d.category)) cats.push(d.category)
  const known = new Set(categoryOrder)
  const extra = cats.filter((c) => !known.has(c)).sort((a, b) => a.localeCompare(b, 'de'))
  const order = [...categoryOrder, ...extra]
  const sortDocs = (list) =>
    list.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.title).localeCompare(String(b.title), 'de'))
  const groups = order.map((category) => ({ category, docs: sortDocs(docs.filter((d) => (d.category || '') === category)) }))
  const uncategorised = docs.filter((d) => !d.category)
  if (uncategorised.length) groups.push({ category: '', docs: sortDocs(uncategorised) })
  return groups
}

// Move a doc one step up/down within its category: returns [{ id, sort_order }]
// for every doc of that category, renumbered 0…n so the order is explicit.
export function reorderWithin(docs, id, dir) {
  const doc = docs.find((d) => d.id === id)
  if (!doc) return []
  const list = docs
    .filter((d) => (d.category || '') === (doc.category || ''))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.title).localeCompare(String(b.title), 'de'))
  const i = list.findIndex((d) => d.id === id)
  const j = i + dir
  if (j < 0 || j >= list.length) return []
  ;[list[i], list[j]] = [list[j], list[i]]
  return list.map((d, k) => ({ id: d.id, sort_order: k })).filter((u) => docs.find((d) => d.id === u.id).sort_order !== u.sort_order)
}

// --- search -----------------------------------------------------------------------

const CTX = 48
// → [{ id, title, category, count, snippets: [{ pre, match, post, anchor }] }]
// `anchor` is the id of the heading the match sits under (for the jump).
export function searchDocs(docs = [], query, maxSnippets = 3) {
  const qq = String(query ?? '').trim().toLowerCase()
  if (!qq) return []
  const out = []
  for (const d of docs) {
    const body = String(d.body ?? '')
    const hay = body.toLowerCase()
    const titleHit = String(d.title ?? '').toLowerCase().includes(qq)
    let idx = hay.indexOf(qq)
    if (idx === -1 && !titleHit) continue
    const heads = idx === -1 ? [] : headingPositions(body)
    let count = 0
    const snippets = []
    while (idx !== -1) {
      count++
      if (snippets.length < maxSnippets) {
        const from = Math.max(0, idx - CTX)
        const to = Math.min(body.length, idx + qq.length + CTX)
        const clean = (s) => s.replace(/[#>*_`|]+/g, ' ').replace(/\s+/g, ' ')
        const h = heads.filter((x) => x.pos <= idx).pop()
        snippets.push({
          pre: (from > 0 ? '… ' : '') + clean(body.slice(from, idx)),
          match: body.slice(idx, idx + qq.length),
          post: clean(body.slice(idx + qq.length, to)) + (to < body.length ? ' …' : ''),
          anchor: h ? h.id : null,
        })
      }
      idx = hay.indexOf(qq, idx + qq.length)
    }
    out.push({ id: d.id, title: d.title, category: d.category, count, titleHit, snippets })
  }
  return out.sort((a, b) => Number(b.titleHit) - Number(a.titleHit) || b.count - a.count)
}

// Heading ids with their character position in the body (ATX headings).
function headingPositions(body) {
  const ids = headingsOf(body)
  const out = []
  const re = /^(#{1,6})\s+(.+)$/gm
  let m
  let k = 0
  let inFence = false
  const fences = []
  const fenceRe = /^```/gm
  let f
  while ((f = fenceRe.exec(body))) fences.push(f.index)
  while ((m = re.exec(body))) {
    inFence = fences.filter((p) => p < m.index).length % 2 === 1
    if (inFence) continue
    if (ids[k]) out.push({ pos: m.index, id: ids[k].id })
    k++
  }
  return out
}

// --- export -------------------------------------------------------------------------

export function docFilePath(doc) {
  const cat = slugify(doc.category || 'ohne-kategorie')
  return `wissen/${cat}/${doc.slug || slugify(doc.title)}.md`
}

// --- seed adapter (seed/ilema/bibliothek/*.md) ------------------------------------------

export const LIBRARY_FILE = 'bibliothek'
const str = (v) => (v == null ? '' : String(v))

export function libraryContent(row) {
  return {
    slug: str(row?.slug),
    title: str(row?.title),
    category: str(row?.category),
    body: str(row?.body),
    source: str(row?.source),
    source_version: str(row?.source_version),
  }
}

// files: [{ name, text }] + the index (for the order). → { version, docs }
export function buildLibrarySeed(files, index = []) {
  const order = new Map(index.map((e, i) => [e.slug, i]))
  const docs = files.map(({ name, text }) => {
    const { data, body } = parseFrontMatter(text)
    const slug = data.slug || name.replace(/\.md$/, '')
    return {
      slug,
      title: data.title || slug,
      category: data.category || '',
      source: data.source || '',
      source_version: data.source_version || '',
      body: body.replace(/^\s*\n/, ''),
      order: order.has(slug) ? order.get(slug) : 1000,
    }
  })
  docs.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug))
  // The folder has no version number: a short content hash stands in for it.
  const version = hashString(docs.map((d) => `${d.slug}\n${d.title}\n${d.body}`).join('\n\n')).slice(0, 8)
  return { version, docs }
}

export const LIBRARY_SEED = {
  id: 'lore_docs',
  file: LIBRARY_FILE,
  label: 'Wissen (Bibliothek)',
  table: 'lore_docs',
  records: (json) => json?.docs || [],
  version: (json) => json?.version ?? '',
  key: (rec) => rec.slug,
  toRow: (rec) => libraryContent(rec),
  content: (row) => libraryContent(row),
  createOnly: (rec) => ({ sort_order: rec.order ?? 0 }),
  fields: [
    ['title', 'Titel'],
    ['category', 'Kategorie'],
    ['slug', 'Kurzname'],
    ['source', 'Quelle'],
    ['source_version', 'Quellversion'],
    ['body', 'Text'],
  ],
  diffFields: ['body'],
  describe: (r) => `${r.title} (${r.category || 'ohne Kategorie'})`,
}
