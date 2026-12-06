# Ilema seed data

Built from the ten source PDFs (conlang Phases 1–5, Praemali dictionary v2.8, pantheon, place & title registry, The Night Sky of Ilema, Maksaarin rules). These files are **import sources**, not the live data: once imported, the app's database is the source of truth, and editing happens in the app.

| File | Contents | Goes into |
|---|---|---|
| `ilema-lexikon.json` | 138 roots (39 from Phase 3 + 99 from the dictionary) with 886 forms, 2 fixed compounds (fatakil, famaknun), 14 terms (colours, kinship, Maksaarin/Tavvarlaa/Aninokt), 64 function words (Phase 5 index), 6 ritual phrases | `lexicon` |
| `ilema-orte.json` | 5 regions, 51 places (capital, 5 regional capitals, 38 villages, 2 special places, 3 sacred/cursed places, Praema, Ilema), 6 Praemali chapter titles for Book 1 | regions, place cards, chapters |
| `ilema-pantheon.json` | 18 gods (2 primordials, 12 creator gods, 4 Santulan) + 8 relationships (6 creator sibling pairs, Nektus–Mortius, Nektus → Shamuun) | character cards (role gottheit), relationships |
| `ilema-sternbilder.json` | 12 constellations (gaps, heights, letters, colour, sky anchor), the height code rules, and the full night-sky chart: 950 soul stars, Edda & Petran's two stars | constellations, sky chart |
| `bibliothek/*.md` + `bibliothek-index.json` | 10 reference documents (Markdown with front matter) | library docs |

## Conventions
- **Stable keys.** Every record has a stable key for re-imports: lexicon `id` (`n-k-t`, `fn:ak`, `term:shamni`, `phrase:1`), place/god/region `name`, constellation `god`, document `slug`.
- **Source language.** Meanings and notes are English, as in the sources. UI labels are German. The lexicon has room for German glosses later (`gloss_de`, empty).
- **Lexicon forms.** `template` is the Phase 2 template name where the source gives it (Phase 3 tables); dictionary forms often have none. Abstract forms with sacred/common variants are split into two forms with `register`.
- **`name_links`.** Names (gods, places, characters) built on that root. Derived from "Name connection" notes, the Phase 3 anchor-name index, the gods' roots and the roots cited in place etymologies.
- **Sky coordinates.** Sky units, origin top-left, y downward. A code star is at `(anchor.x + cumulative gaps, anchor.y − height)`. Verified: every constellation's heights spell its god's name, and the chart reproduces the PDF star for star.
- **Library docs.** Content that now lives as structured data was taken out of the documents (roots and forms, function-word index, ritual phrases, place rows, god tables, per-constellation grids), and each such spot carries a note pointing to where it lives in the app. Everything else is the full text.

## Reconstructed characters
The source PDFs themselves show several characters as black squares (the PDF font had no glyph for them): template subscripts (C₁C₂C₃) and IPA symbols (ʃ, ŋ, ʁ, ɛ, ɪ, ɔ, ʊ, ː). They were reconstructed from context. Four uncertain spots in the Phase 1 document are marked ⚠: the ritual form *Amrekh* [am.ʁɛx], Dwenrih /dvɛnʁɪh/, Adneroth /adnəʁɔt/, and the diphthong *ea* /eːa/.

## Inconsistencies found in the sources (kept as written, not fixed)
1. **M-R-K abstract:** "mukaak (sacred) / murak (common)". The sacred form probably should be *muraak*, following every other abstract.
2. **"or":** the Phase 5 word index has *ves*, while Phase 5's design decisions say *vel* (or). *vel* is also the construct form of "song".
3. **"Fight or die":** Phase 5's example *Taran ves marat* uses *marat* ("committed evil", M-R-T). "Died" is *marak* (M-R-K), so this looks like a leftover from before M-R-T was redefined as evil.
4. **"He sees evil":** Phase 2's example *Tal marit morten* glosses *marit* as "sees". *marit* means "is acting with evil"; seeing is *varis* or *sariv*.
5. **farognl** ("calm") under R-G-N has an unusual final -l. The regular negated form would be *farogn*.
6. **Root counts:** Phase 3 says 40 roots and lists 39. The dictionary's count table adds up to 139 but states 138, and its last page still says "Version 1.0 … 104 roots". The actual number of distinct roots across both documents is 138.
7. **Breeso** is the canon spelling (confirmed by the author). The names registry and older chapter plans had the typo "Bresso".
