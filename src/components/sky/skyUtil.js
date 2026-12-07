// Small helpers shared by the sky components.
import { characterTitles } from '../../lib/titles.js'

// AddCombo options for characters: searchable by name, aliases and titles.
export function titleCharacterOptions(characters = []) {
  return characters
    .map((c) => ({
      id: c.id,
      name: c.name,
      terms: [...(Array.isArray(c.card?.aliases) ? c.card.aliases : []), ...characterTitles(c)],
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'))
}

export const constellationLabel = (c) => (c ? `${c.god_name} (${c.element_de})` : '')
