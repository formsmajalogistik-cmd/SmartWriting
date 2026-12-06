// Character TITLES ("Titel") — epithets such as the gods carry, stored as an
// ordered list in the card jsonb (card.titles). The FIRST title is the primary
// one, shown in a smaller, muted line beneath the name wherever the name
// appears; all titles are searchable. Titles are never link targets in the
// prose (they usually contain spaces) — a short form goes into the aliases.

const norm = (s) => (s || '').trim().toLowerCase()

// The title list, cleaned: trimmed strings, empties dropped, order kept.
export function characterTitles(character) {
  const list = character?.card?.titles
  if (!Array.isArray(list)) return []
  return list.map((t) => (typeof t === 'string' ? t.trim() : '')).filter(Boolean)
}

export const primaryTitle = (character) => characterTitles(character)[0] || ''

// The first title containing the query (case-insensitive), or null.
export function matchingTitle(character, query) {
  const q = norm(query)
  if (!q) return null
  return characterTitles(character).find((t) => t.toLowerCase().includes(q)) || null
}

// Does a character match a search by name, alias or title? Returns how:
// { via: 'name' | 'alias' | 'title', text } or null.
export function characterSearchMatch(character, query) {
  const q = norm(query)
  if (!q) return { via: 'name', text: character?.name || '' }
  if (norm(character?.name).includes(q)) return { via: 'name', text: character.name }
  const aliases = Array.isArray(character?.card?.aliases) ? character.card.aliases : []
  const alias = aliases.find((a) => norm(a).includes(q))
  if (alias) return { via: 'alias', text: alias }
  const title = matchingTitle(character, q)
  if (title) return { via: 'title', text: title }
  return null
}

// Truncate for tight spaces (the full text goes into a hover title).
export function truncate(text, max = 40) {
  const s = text || ''
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}

// Move one entry of a list (drag & drop / up-down reorder).
export function moveItem(list, from, to) {
  const out = [...list]
  if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out
  const [item] = out.splice(from, 1)
  out.splice(to, 0, item)
  return out
}
