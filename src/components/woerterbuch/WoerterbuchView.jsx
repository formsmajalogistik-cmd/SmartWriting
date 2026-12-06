import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Plus, FileJson, Pencil } from 'lucide-react'
import { useStore } from '../../state/store.jsx'
import { isEditedSinceImport } from '../../lib/seedImport.js'
import { seedSourceFor } from '../../lib/seedSources.js'
import {
  KIND_LABELS,
  KINDS,
  searchLexicon,
  matchesFilters,
  filterOptions,
  groupByDomain,
  functionCategoryLabel,
  phraseParts,
  LEXICON_SEED,
  templateLabel,
} from '../../lib/woerterbuch.js'
import EntryDetail, { EntryEditor, RegisterBadge } from './EntryDetail.jsx'
import SeedImportDialog from '../SeedImportDialog.jsx'

// The Praemali-Wörterbuch: one search over everything (headwords, all forms,
// roots, meanings, optionally notes), filters, per-kind lists, a detail pane
// with inline editing, and the seed import.

const LISTS = [
  ['roots', 'Wurzeln', (e) => e.kind === 'root' || e.kind === 'compound'],
  ['function', 'Funktionswörter', (e) => e.kind === 'function'],
  ['terms', 'Begriffe', (e) => e.kind === 'term'],
  ['phrases', 'Phrasen', (e) => e.kind === 'phrase'],
]
const listOfKind = (kind) => (kind === 'function' ? 'function' : kind === 'term' ? 'terms' : kind === 'phrase' ? 'phrases' : 'roots')

function EditedMark({ entry }) {
  const edited = entry.seed_key ? isEditedSinceImport(LEXICON_SEED, entry) : false
  return edited ? (
    <span className="wb-edited-mark" title="in der App geändert">
      <Pencil size={11} />
    </span>
  ) : null
}

function EntryRow({ entry, selected, onSelect, children }) {
  return (
    <li>
      <button type="button" className={`wb-row ${selected ? 'on' : ''}`} onClick={() => onSelect(entry.id)} data-entry={entry.seed_key || entry.id}>
        {children}
        <EditedMark entry={entry} />
      </button>
    </li>
  )
}

function SearchResults({ results, selectedId, onSelect }) {
  if (!results.length) return <p className="hint wb-empty">Keine Treffer.</p>
  return (
    <ul className="wb-list wb-results">
      {results.map(({ entry, hits, moreForms }) => (
        <EntryRow key={entry.id} entry={entry} selected={entry.id === selectedId} onSelect={onSelect}>
          <span className="wb-row-main">
            <b className="wb-row-head">{entry.headword || entry.root}</b>
            {entry.root && entry.kind !== 'phrase' && <span className="wb-root">{entry.root}</span>}
            <span className="wb-kind">{KIND_LABELS[entry.kind]}</span>
          </span>
          <span className="wb-row-gloss">{entry.gloss}</span>
          {hits.some((h) => h.type !== 'gloss') && (
            <ul className="wb-hits">
              {hits.filter((h) => h.type !== 'gloss').map((h, i) => (
                <li key={i} className={`wb-hit wb-hit-${h.type}`}>
                  {h.type === 'form' || h.type === 'meaning' ? (
                    <>
                      <b className="wb-hit-form">{h.form}</b> — {h.meaning}
                      {h.template && <span className="wb-hit-tpl"> · {templateLabel(h.template)}</span>}
                      <RegisterBadge register={h.register} />
                    </>
                  ) : h.type === 'root' ? (
                    <>Wurzel {h.text}</>
                  ) : h.type === 'name' ? (
                    <>Name: {h.text}</>
                  ) : (
                    <>Notiz: {h.text}</>
                  )}
                </li>
              ))}
              {moreForms > 0 && <li className="wb-hit wb-more">+{moreForms} weitere Formen</li>}
            </ul>
          )}
        </EntryRow>
      ))}
    </ul>
  )
}

function KindList({ list, entries, selectedId, onSelect }) {
  if (!entries.length) return <p className="hint wb-empty">Keine Einträge.</p>
  if (list === 'roots') {
    const sorted = entries.slice().sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'root' ? -1 : 1) || (a.root || a.headword).localeCompare(b.root || b.headword, 'de'))
    return (
      <ul className="wb-list">
        {sorted.map((e) => (
          <EntryRow key={e.id} entry={e} selected={e.id === selectedId} onSelect={onSelect}>
            <span className="wb-row-main">
              {e.kind === 'root' ? <span className="wb-root">{e.root || '—'}</span> : <span className="wb-kind">Kompositum</span>}
              <b className="wb-row-head">{e.headword}</b>
              <span className="wb-count" title="Formen">{(e.forms || []).length}</span>
            </span>
            <span className="wb-row-gloss">{e.gloss}</span>
          </EntryRow>
        ))}
      </ul>
    )
  }
  if (list === 'phrases') {
    return (
      <table className="wb-phrases">
        <thead>
          <tr>
            <th>Phrase</th>
            <th>Glossierung</th>
            <th>Übersetzung</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => {
            const p = phraseParts(e)
            return (
              <tr key={e.id} className={e.id === selectedId ? 'on' : ''} onClick={() => onSelect(e.id)} data-entry={e.seed_key || e.id}>
                <td className="wb-phrase-text">
                  {p.phrase}
                  <EditedMark entry={e} />
                </td>
                <td className="wb-glossing">{p.glossing || p.extraNotes}</td>
                <td>{p.translation}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  }
  const kind = list === 'function' ? 'function' : 'term'
  const groups = groupByDomain(entries, kind, kind === 'function' ? functionCategoryLabel : (d) => d || 'ohne Bereich')
  return (
    <div className="wb-groups">
      {groups.map((g) => (
        <section key={g.domain} className="wb-group">
          <h4>
            {g.label}
            {kind === 'function' && g.domain && g.label !== g.domain && <span className="wb-group-raw"> · {g.domain}</span>}
            <span className="wb-count">{g.entries.length}</span>
          </h4>
          <ul className="wb-list">
            {g.entries.map((e) => (
              <EntryRow key={e.id} entry={e} selected={e.id === selectedId} onSelect={onSelect}>
                <span className="wb-row-main">
                  <b className="wb-row-head">{e.headword}</b>
                  <span className="wb-row-gloss inline">{e.gloss}</span>
                </span>
              </EntryRow>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export default function WoerterbuchView() {
  const { lexicon, createLexiconEntry, lexiconFocus, consumeLexiconFocus } = useStore()
  const [query, setQuery] = useState('')
  const [notesToo, setNotesToo] = useState(false)
  const [filters, setFilters] = useState({ kind: '', domain: '', source: '', register: '' })
  const [list, setList] = useState('roots')
  const [selectedId, setSelectedId] = useState(null)
  const [creating, setCreating] = useState(null) // kind | null
  const [importing, setImporting] = useState(false)
  const source = seedSourceFor('lexicon')
  const listRef = useRef(null)
  // A new query (or list) starts at the top of the list.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [query, list])

  // Opened from the global Suche on a particular entry.
  useEffect(() => {
    if (!lexiconFocus) return
    const e = lexicon.find((x) => x.id === lexiconFocus)
    if (e) {
      setQuery('')
      setList(listOfKind(e.kind))
      setSelectedId(e.id)
      setCreating(null)
    }
    consumeLexiconFocus()
  }, [lexiconFocus, lexicon, consumeLexiconFocus])

  const { domains, sources } = useMemo(() => filterOptions(lexicon), [lexicon])
  const filtered = useMemo(() => lexicon.filter((e) => matchesFilters(e, filters)), [lexicon, filters])
  const results = useMemo(
    () => (query.trim() ? searchLexicon(lexicon, query, { notes: notesToo, filters }) : null),
    [lexicon, query, notesToo, filters],
  )
  const listEntries = useMemo(() => {
    const pred = LISTS.find(([k]) => k === list)[2]
    return filtered.filter(pred)
  }, [filtered, list])
  const selected = selectedId ? lexicon.find((e) => e.id === selectedId) : null
  const setFilter = (k, v) => setFilters((f) => ({ ...f, [k]: v }))
  const hasDetail = Boolean(selected || creating)

  const counts = useMemo(() => {
    const c = {}
    for (const [k, , pred] of LISTS) c[k] = filtered.filter(pred).length
    return c
  }, [filtered])
  const formCount = useMemo(() => lexicon.reduce((n, e) => n + (e.forms || []).length, 0), [lexicon])

  const newKind = { roots: 'root', function: 'function', terms: 'term', phrases: 'phrase' }[list]

  return (
    <div className={`woerterbuch ${hasDetail ? 'has-detail' : ''}`}>
      <div className="wb-toolbar">
        <div className="search-box wb-search">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Form, Wurzel (nkt / N-K-T) oder Bedeutung …"
            aria-label="Wörterbuch durchsuchen"
          />
        </div>
        <label className="checkbox wb-notes-toggle">
          <input type="checkbox" checked={notesToo} onChange={(e) => setNotesToo(e.target.checked)} /> auch Notizen
        </label>
        <div className="wb-filters">
          <select value={filters.kind} onChange={(e) => setFilter('kind', e.target.value)} aria-label="Art">
            <option value="">Alle Arten</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <select value={filters.domain} onChange={(e) => setFilter('domain', e.target.value)} aria-label="Bereich">
            <option value="">Alle Bereiche</option>
            {domains.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select value={filters.source} onChange={(e) => setFilter('source', e.target.value)} aria-label="Quelle">
            <option value="">Alle Quellen</option>
            {sources.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select value={filters.register} onChange={(e) => setFilter('register', e.target.value)} aria-label="Register">
            <option value="">Alle Register</option>
            <option value="sacred">sakral</option>
            <option value="common">gemein</option>
          </select>
        </div>
        <div className="wb-actions">
          <button
            type="button"
            className="toggle with-label"
            onClick={() => {
              setCreating(newKind)
              setSelectedId(null)
            }}
          >
            <Plus size={14} /> Eintrag
          </button>
          {source && (
            <button type="button" className="toggle with-label wb-import-btn" onClick={() => setImporting(true)}>
              <FileJson size={14} /> Aus Quelle importieren …
            </button>
          )}
        </div>
      </div>

      {lexicon.length === 0 && !creating ? (
        <div className="wb-emptystate">
          <p>Das Wörterbuch dieses Projekts ist noch leer.</p>
          {source && (
            <p className="hint">
              Importiere <code>{source.adapter.file}</code> aus <code>{source.folder}</code> — du siehst zuerst eine
              Vorschau, geschrieben wird erst nach deiner Bestätigung.
            </p>
          )}
          {source && (
            <button type="button" className="toggle primary with-label" onClick={() => setImporting(true)}>
              <FileJson size={14} /> Aus Quelle importieren …
            </button>
          )}
        </div>
      ) : (
        <div className="wb-body">
          <div className="wb-listpane" ref={listRef}>
            {results ? (
              <>
                <p className="wb-summary">
                  {results.length} {results.length === 1 ? 'Eintrag' : 'Einträge'} für „{query.trim()}“
                </p>
                <SearchResults results={results} selectedId={selectedId} onSelect={(id) => { setSelectedId(id); setCreating(null) }} />
              </>
            ) : (
              <>
                <nav className="seg wb-lists" aria-label="Listen">
                  {LISTS.map(([k, label]) => (
                    <button key={k} type="button" className={`seg-btn ${list === k ? 'on' : ''}`} onClick={() => setList(k)}>
                      {label} <span className="wb-count">{counts[k]}</span>
                    </button>
                  ))}
                </nav>
                <p className="wb-summary">
                  {lexicon.length} Einträge · {formCount} Formen
                </p>
                <KindList list={list} entries={listEntries} selectedId={selectedId} onSelect={(id) => { setSelectedId(id); setCreating(null) }} />
              </>
            )}
          </div>
          <div className="wb-detail">
            {creating ? (
              <div className="wb-detail-inner">
                <h3>Neuer Eintrag</h3>
                <EntryEditor
                  entry={{ kind: creating }}
                  entries={lexicon}
                  domains={domains}
                  sources={sources}
                  onOpen={(id) => {
                    setCreating(null)
                    setSelectedId(id)
                  }}
                  onCancel={() => setCreating(null)}
                  onSave={async (fields) => {
                    const e = await createLexiconEntry(fields)
                    setCreating(null)
                    setSelectedId(e.id)
                    setList(listOfKind(e.kind))
                  }}
                />
              </div>
            ) : selected ? (
              <EntryDetail
                key={selected.id}
                entry={selected}
                entries={lexicon}
                domains={domains}
                sources={sources}
                onOpen={setSelectedId}
                onBack={() => setSelectedId(null)}
              />
            ) : (
              <p className="hint wb-pick">Wähle einen Eintrag, um Formen, Notizen und Namen zu sehen.</p>
            )}
          </div>
        </div>
      )}

      {importing && source && <SeedImportDialog source={source} existingRows={lexicon} onClose={() => setImporting(false)} />}
    </div>
  )
}
