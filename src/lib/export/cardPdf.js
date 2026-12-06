// The TEXT of a character / place card sheet (A4 reference PDF), as pdfmake
// nodes. Pure — no pdfmake, no DOM — so what goes onto the sheet is unit-tested
// (the rendered PDF embeds a subset font, so its text isn't directly readable).
// pdf.js adds the portrait and renders.
import { characterTitles } from '../titles.js'

function fieldRows(card, fields = [], fromCard) {
  const rows = []
  for (const f of fields) {
    let v = fromCard ? card.card?.[f.key] : card[f.key]
    if (Array.isArray(v)) v = v.filter(Boolean).join(', ')
    if (v == null || String(v).trim() === '') continue
    rows.push({ text: f.label, style: 'label' })
    rows.push({ text: String(v), margin: [0, 0, 0, 2] })
  }
  return rows
}

export function cardPdfNodes(kind, card, config) {
  const nodes = [{ text: card.name || '(ohne Namen)', style: 'h1' }]
  if (kind === 'character') {
    const titles = characterTitles(card)
    // Primary title beneath the name; further titles on their own line.
    if (titles.length) nodes.push({ text: titles[0], style: 'meta', italics: true, margin: [0, 0, 0, 2] })
    if (titles.length > 1) nodes.push({ text: `Weitere Titel: ${titles.slice(1).join(' · ')}`, style: 'meta' })
  }
  if (!card.name_final) nodes.push({ text: 'provisorischer Name', style: 'meta' })
  nodes.push(...fieldRows(card, config.topFields, false))
  if (config.detailFields) nodes.push(...fieldRows(card, config.detailFields, true))
  if (config.listFields) nodes.push(...fieldRows(card, config.listFields, true))
  if (config.physicalNotes) nodes.push(...fieldRows(card, config.physicalNotes, true))
  nodes.push(...fieldRows(card, config.cardFields, true))
  return nodes
}
