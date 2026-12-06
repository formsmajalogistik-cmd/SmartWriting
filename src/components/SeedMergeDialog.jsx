import { useEffect, useMemo, useRef, useState } from 'react'
import { X, Loader2, ChevronDown, ChevronRight, Check, AlertTriangle, FileJson } from 'lucide-react'
import { useStore } from '../state/store.jsx'
import { newId as makeId } from '../data/types.js'
import { planIlemaMerge, buildIlemaWrites, writeCount, describeItem, SECTION_LABELS, takenByOther } from '../lib/ilemaMerge.js'
import { relType } from '../lib/relationships.js'
import { ImportLog, countsText } from './SeedImportLog.jsx'

// Merge preview for Orte & Pantheon: per section neu / ergänzt / unverändert /
// Konflikt, nothing written until confirmed. Only EMPTY fields are filled;
// everything the author wrote stays — the preview lists those as "bleibt".

const SECTION_ORDER = ['regions', 'places', 'gods', 'relationships', 'chapterTitles']
const STATUS = {
  konflikt: 'Konflikt',
  offen: 'ohne Kapitel',
  neu: 'neu',
  ergaenzt: 'ergänzt',
  uebersprungen: 'übersprungen',
  unveraendert: 'unverändert',
}

const short = (v, n = 90) => {
  const s = Array.isArray(v) ? v.join(', ') : String(v ?? '')
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
function fieldText(f) {
  if (f.mode === 'union') return `+ ${(f.adds || []).join(', ')}`
  if (f.show != null && f.show !== '') return f.show
  return short(f.value)
}

function Value({ v }) {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return <span className="si-empty">—</span>
  return <span className="si-text">{Array.isArray(v) ? v.join(', ') : String(v)}</span>
}

export default function SeedMergeDialog({ source, onClose }) {
  const store = useStore()
  const { applySeedMerge, activeProject, seedImports } = store
  // The preview is computed from the data AS IT IS when the dialog opens.
  const [snapshot] = useState(() => ({
    regions: store.regions,
    places: store.places,
    characters: store.characters,
    relationships: store.relationships,
    chapters: store.chapters,
    books: activeProject?.settings?.books ?? [],
  }))
  const [seeds, setSeeds] = useState(null)
  const [error, setError] = useState(null)
  const [decisions, setDecisions] = useState({ targets: {}, fields: {}, assign: {} })
  const [open, setOpen] = useState({})
  const [phase, setPhase] = useState('preview')
  const [result, setResult] = useState(null)
  const ids = useRef(new Map())
  const newId = (section, key) => {
    const k = `${section}:${key}`
    if (!ids.current.has(k)) ids.current.set(k, makeId())
    return ids.current.get(k)
  }

  useEffect(() => {
    let cancelled = false
    source
      .load()
      .then((s) => !cancelled && setSeeds(s))
      .catch((e) => !cancelled && setError(e?.message || String(e)))
    return () => {
      cancelled = true
    }
  }, [source])

  const plan = useMemo(
    () => (seeds ? planIlemaMerge({ orte: seeds.orte, pantheon: seeds.pantheon, data: snapshot, decisions, newId }) : null),
    // newId is stable through the ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seeds, snapshot, decisions],
  )
  const writes = useMemo(
    () => (plan ? buildIlemaWrites(plan, { decisions, orte: seeds.orte, pantheon: seeds.pantheon }) : null),
    [plan, decisions, seeds],
  )
  const total = writes ? writeCount(writes) : 0
  const setDecision = (group, key, value) => setDecisions((d) => ({ ...d, [group]: { ...d[group], [key]: value } }))
  const toggle = (k) => setOpen((o) => ({ ...o, [k]: !(o[k] ?? defaultOpen(k)) }))
  const defaultOpen = (k) => k.endsWith(':konflikt') || k.endsWith(':offen')
  const isOpen = (k) => open[k] ?? defaultOpen(k)
  const chapterLabel = (c) => {
    const b = snapshot.books.findIndex((x) => x.id === c.book)
    return `${b >= 0 ? `Buch ${b + 1} · ` : ''}${c.number != null ? `${c.number}. ` : ''}${c.title}`
  }
  const charLabel = (c) => `${c.name}${c.role ? ` (${{ deity: 'Gottheit', protagonist: 'Protagonist', antagonist: 'Antagonist', companion: 'Begleiter', minor: 'Nebenfigur', randfigur: 'Randfigur' }[c.role] || c.role})` : ''}`
  async function confirm() {
    setPhase('applying')
    try {
      const logs = await applySeedMerge({ writes, logs: writes.logs })
      setResult(logs)
      setPhase('done')
    } catch (e) {
      setError(e?.message || String(e))
      setPhase('preview')
    }
  }

  function ItemRow({ section, it }) {
    const dkey = `${section}:${it.key}`
    if (section === 'relationships') {
      return (
        <li className="sm-item" data-key={it.key}>
          <span className="sm-name">
            {it.rec.from} — {relType(it.type).label} — {it.rec.to}
          </span>
          {it.rec.note && <span className="sm-detail"> · {it.rec.note}</span>}
          {it.reason && <span className="sm-detail sm-dim"> · {it.reason}</span>}
        </li>
      )
    }
    const { writes: w, kept } = describeItem(it)
    const label = section === 'chapterTitles' ? `${it.rec.title_de} → ${it.rec.title_praemali}` : it.rec.name
    return (
      <li className={`sm-item ${it.status}`} data-key={it.key}>
        <div className="sm-line">
          <span className="sm-name">{label}</span>
          {it.row && section !== 'chapterTitles' && it.row.name !== it.rec.name && (
            <span className="sm-detail"> → Karte „{it.row.name}“</span>
          )}
          {section === 'chapterTitles' && it.row && <span className="sm-detail"> → {chapterLabel(it.row)}</span>}
        </div>
        {it.status === 'konflikt' && it.kind === 'match' && (
          <div className="sm-pick">
            <AlertTriangle size={13} />{' '}
            {section === 'chapterTitles'
              ? 'Mehrere Kapitel heißen so:'
              : it.owned
                ? `Die Karte „${it.candidates[0].name}“ ist schon einem anderen Eintrag der Quelle zugeordnet:`
                : 'Passt auf mehrere Karten:'}{' '}
            <select
              value={decisions.targets[dkey] || 'skip'}
              onChange={(e) => setDecision('targets', dkey, e.target.value)}
              aria-label={`Ziel für ${it.key}`}
            >
              <option value="skip">Überspringen</option>
              {it.candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  in „{section === 'chapterTitles' ? chapterLabel(c) : section === 'gods' ? charLabel(c) : c.name}“ übernehmen
                </option>
              ))}
            </select>
          </div>
        )}
        {it.status === 'offen' && (
          <div className="sm-pick">
            Kein Kapitel in Buch 1 heißt „{it.rec.title_de}“.{' '}
            <select value={decisions.assign[it.key] || ''} onChange={(e) => setDecision('assign', it.key, e.target.value)} aria-label={`Kapitel für ${it.rec.title_de}`}>
              <option value="">für später aufheben</option>
              {snapshot.chapters.map((c) => (
                <option key={c.id} value={c.id} disabled={takenByOther(c, it.key)}>
                  {chapterLabel(c)}
                  {takenByOther(c, it.key)
                    ? ` — schon dem Registertitel „${String(c.seed_meta['ilema-orte.json'].key).split(':').slice(1).join(':')}“ zugeordnet`
                    : c.praemali_title
                      ? ` — eigener Titel „${c.praemali_title}“ bleibt`
                      : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        {it.candidates && it.row && <div className="sm-detail sm-dim">Ziel gewählt: {section === 'gods' ? charLabel(it.row) : it.row.name}</div>}
        {w.length > 0 && (
          <ul className="sm-fields">
            {w.map((f) => (
              <li key={f.path}>
                <span className="sm-flabel">{f.label}:</span> {fieldText(f)}
                {f.action === 'update' && <span className="sm-dim"> (aus der Quelle aktualisiert)</span>}
              </li>
            ))}
          </ul>
        )}
        {kept.length > 0 && (
          <div className="sm-kept">
            bleibt deins: {kept.map((f) => `${f.label}${f.mine != null && f.mode !== 'block' ? ` („${short(f.path === 'role' ? { deity: 'Gottheit', antagonist: 'Antagonist', protagonist: 'Protagonist', companion: 'Begleiter', minor: 'Nebenfigur', randfigur: 'Randfigur' }[f.mine] || f.mine : f.mine, 40)}“)` : ''}`).join(', ')}
          </div>
        )}
        {it.fields
          .filter((f) => f.action === 'conflict')
          .map((f) => {
            const fk = `${dkey}|${f.path}`
            const choice = decisions.fields[fk] || 'mine'
            return (
              <div className="sm-fconflict" key={f.path}>
                <div className="si-conflict-head">
                  <span className="si-label">
                    <AlertTriangle size={13} /> {f.label}: von dir geändert, in der Quelle auch
                  </span>
                  <div className="seg si-choice">
                    {[
                      ['mine', 'Meine behalten'],
                      ['new', 'Neue übernehmen'],
                    ].map(([k, l]) => (
                      <button key={k} type="button" className={`seg-btn ${choice === k ? 'on' : ''}`} onClick={() => setDecision('fields', fk, k)}>
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
                <table className="si-diff">
                  <thead>
                    <tr>
                      <th className={choice === 'mine' ? 'chosen' : ''}>In der App (meine)</th>
                      <th className={choice === 'new' ? 'chosen' : ''}>Neu aus der Quelle</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className={choice === 'mine' ? 'chosen' : ''}>
                        <Value v={f.mine} />
                      </td>
                      <td className={choice === 'new' ? 'chosen' : ''}>
                        <Value v={f.value} />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )
          })}
      </li>
    )
  }

  return (
    <div className="modal-scrim" onMouseDown={phase === 'applying' ? undefined : onClose}>
      <div className="modal seed-import seed-merge" role="dialog" aria-label="Import aus Quelle" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>
            <FileJson size={16} /> Import: {source.label}
          </h3>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen" disabled={phase === 'applying'}>
            <X size={18} />
          </button>
        </div>
        <div className="si-body">
          <p className="si-meta">
            Quellen{' '}
            {source.files.map((f, i) => (
              <span key={f}>
                {i > 0 && ', '}
                <code>
                  {source.folder}/{f}
                </code>
                {plan && ` v${plan.files[f]?.version}`}
              </span>
            ))}{' '}
            · Ziel: Projekt <b>{activeProject?.name}</b>
          </p>
          {error && (
            <p className="si-error">
              <AlertTriangle size={14} /> {error}
            </p>
          )}
          {!plan && !error && (
            <p className="hint">
              <Loader2 className="spin" size={14} /> Quellen werden gelesen …
            </p>
          )}
          {plan && phase !== 'done' && (
            <>
              <p className="hint">
                Vorschau — es wird nichts geschrieben, bis du bestätigst. Gefüllt werden nur leere Felder; was du
                geschrieben hast, bleibt. Lange Texte kommen als markierter Block in die Notizen.
              </p>
              <table className="sm-overview">
                <thead>
                  <tr>
                    <th>Bereich</th>
                    <th>neu</th>
                    <th>ergänzt</th>
                    <th>unverändert</th>
                    <th>Konflikt</th>
                    <th>sonst</th>
                  </tr>
                </thead>
                <tbody>
                  {SECTION_ORDER.map((sec) => {
                    const c = plan.sections[sec].counts
                    return (
                      <tr key={sec} data-section={sec}>
                        <th>{SECTION_LABELS[sec]}</th>
                        <td>{c.neu}</td>
                        <td>{c.ergaenzt}</td>
                        <td>{c.unveraendert}</td>
                        <td className={c.konflikt ? 'warn' : ''}>{c.konflikt}</td>
                        <td>
                          {[c.offen ? `${c.offen} ohne Kapitel` : '', c.uebersprungen ? `${c.uebersprungen} übersprungen` : '', plan.sections[sec].missing?.length ? `${plan.sections[sec].missing.length} nicht mehr in der Quelle` : '']
                            .filter(Boolean)
                            .join(', ')}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>

              {SECTION_ORDER.map((sec) => {
                const S = plan.sections[sec]
                return (
                  <section className="sm-section" key={sec} data-section={sec}>
                    <h4>{SECTION_LABELS[sec]}</h4>
                    {Object.keys(STATUS).map((st) => {
                      const list = S.items.filter((i) => i.status === st)
                      if (!list.length) return null
                      const k = `${sec}:${st}`
                      return (
                        <div className={`si-section ${st === 'konflikt' || st === 'offen' ? 'warn' : ''}`} key={st} data-status={st}>
                          <button type="button" className="si-section-head" onClick={() => toggle(k)} aria-expanded={isOpen(k)}>
                            {isOpen(k) ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            <span>{STATUS[st]}</span>
                            <span className="si-count">{list.length}</span>
                          </button>
                          {isOpen(k) && (
                            <ul className="sm-list">
                              {list.map((it) => (
                                <ItemRow key={it.key} section={sec} it={it} />
                              ))}
                            </ul>
                          )}
                        </div>
                      )
                    })}
                    {S.missing?.length > 0 && (
                      <p className="si-warn">
                        <AlertTriangle size={14} /> Nicht mehr in der Quelle (bleiben unverändert):{' '}
                        {S.missing.map((r) => r.name || r.title).join(', ')}
                      </p>
                    )}
                  </section>
                )
              })}
            </>
          )}
          {phase === 'done' && result && (
            <div className="si-done">
              <p>
                <Check size={16} /> Import abgeschlossen.
              </p>
              <ul className="si-result">
                {result.map((l) => (
                  <li key={l.id}>
                    <b>{l.seed_file}</b>: {countsText(l.counts)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {seedImports.some((l) => source.files.includes(l.seed_file)) && (
            <details className="si-log">
              <summary>Importprotokoll</summary>
              <ImportLog rows={seedImports.filter((l) => source.files.includes(l.seed_file)).slice(0, 10)} />
            </details>
          )}
        </div>
        <div className="si-foot">
          {phase === 'done' ? (
            <button type="button" className="toggle primary" onClick={onClose}>
              Schließen
            </button>
          ) : (
            <>
              <span className="si-summary">
                {!writes
                  ? ''
                  : total === 0
                    ? 'Nichts zu schreiben — alles aktuell.'
                    : `Wird geschrieben: ${['regions', 'places', 'characters', 'relationships', 'chapters']
                        .map((t) => writes[t].creates.length + writes[t].updates.length)
                        .reduce((a, b) => a + b, 0)} Datensätze (${writes.regions.creates.length + writes.places.creates.length + writes.characters.creates.length + writes.relationships.creates.length} neu, ${writes.regions.updates.length + writes.places.updates.length + writes.characters.updates.length + writes.chapters.updates.length} ergänzt)`}
              </span>
              <button type="button" className="toggle" onClick={onClose} disabled={phase === 'applying'}>
                Abbrechen
              </button>
              <button type="button" className="toggle primary si-confirm" onClick={confirm} disabled={!plan || total === 0 || phase === 'applying'}>
                {phase === 'applying' ? <Loader2 className="spin" size={14} /> : null} Import ausführen
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
