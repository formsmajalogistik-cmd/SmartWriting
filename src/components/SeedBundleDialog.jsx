import { useEffect, useMemo, useRef, useState } from 'react'
import { X, Loader2, ChevronDown, ChevronRight, Check, AlertTriangle, FileJson } from 'lucide-react'
import { useStore } from '../state/store.jsx'
import { newId as makeId } from '../data/types.js'
import { buildImportWrites, compareFields, STATUS_LABELS } from '../lib/seedImport.js'
import { familyWrites } from '../lib/sky/skySeed.js'
import { diffLines } from '../lib/lineDiff.js'
import { ImportLog, countsText } from './SeedImportLog.jsx'

// Multi-part seed import (Wissen, Sternbilder): one PREVIEW over several
// tables — neu / geändert / unverändert / Konflikt / nicht mehr in der Quelle
// per part — and nothing is written until confirmed. Conflicts on long text
// show a side-by-side line diff (only the changed stretches + context).

const CHOICES = [
  ['mine', 'Meine behalten'],
  ['new', 'Neue übernehmen'],
  ['skip', 'Überspringen'],
]
const LIST_LIMIT = 200

function short(v, n = 140) {
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

// Side-by-side line diff; runs of more than 6 equal lines collapse.
export function LineDiff({ mine, theirs }) {
  const { rows } = useMemo(() => diffLines(mine ?? '', theirs ?? ''), [mine, theirs])
  const out = []
  let run = []
  const flush = (end) => {
    if (run.length > 6) {
      const keepHead = out.length ? 3 : 0
      const keepTail = end ? 0 : 3
      out.push(...run.slice(0, keepHead))
      out.push({ gap: run.length - keepHead - keepTail })
      out.push(...run.slice(run.length - keepTail))
    } else out.push(...run)
    run = []
  }
  for (const r of rows) {
    if (r.type === 'equal') run.push(r)
    else {
      flush(false)
      out.push(r)
    }
  }
  flush(true)
  return (
    <div className="compare-grid sb-diff" role="table" aria-label="Zeilenvergleich">
      <div className="compare-row sb-diff-head">
        <div>In der App (meine)</div>
        <div>Neu aus der Quelle</div>
      </div>
      {out.map((row, i) =>
        row.gap != null ? (
          <div className="sb-diff-gap" key={i}>
            … {row.gap} unveränderte Zeilen …
          </div>
        ) : (
          <div className="compare-row" key={i}>
            <div className={`compare-cell left ${row.type}`}>{row.left == null ? <span className="empty-line" /> : row.left || ' '}</div>
            <div className={`compare-cell right ${row.type}`}>{row.right == null ? <span className="empty-line" /> : row.right || ' '}</div>
          </div>
        ),
      )}
    </div>
  )
}

function Collapsible({ title, count, open, onToggle, tone, children, testId }) {
  if (!count) return null
  return (
    <div className={`si-section ${tone || ''}`} data-status={testId}>
      <button type="button" className="si-section-head" onClick={onToggle} aria-expanded={open}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <span>{title}</span>
        <span className="si-count">{count}</span>
      </button>
      {open && <div className="si-section-body">{children}</div>}
    </div>
  )
}

export default function SeedBundleDialog({ source, onClose }) {
  const store = useStore()
  const { applySeedBundle, activeProject, seedImports } = store
  const [snapshot] = useState(() => ({
    loreDocs: store.loreDocs,
    constellations: store.constellations,
    skyStars: store.skyStars,
    skyChart: store.skyChart,
    characters: store.characters,
  }))
  const [loaded, setLoaded] = useState(null)
  const [error, setError] = useState(null)
  const [conflicts, setConflicts] = useState({}) // "<part>|<key>" → mine | new | skip
  const [missing, setMissing] = useState({}) // "<part>|<rowId>" → keep | delete
  const [fieldChoices, setFieldChoices] = useState({}) // fill parts: "<key>|<path>" → mine | new
  const [open, setOpen] = useState({})
  const [diffOpen, setDiffOpen] = useState({})
  const [phase, setPhase] = useState('preview')
  const [result, setResult] = useState(null)
  const ids = useRef(new Map())
  const newId = (part, key) => {
    const k = `${part}:${key}`
    if (!ids.current.has(k)) ids.current.set(k, makeId())
    return ids.current.get(k)
  }

  useEffect(() => {
    let cancelled = false
    source
      .load()
      .then((l) => !cancelled && setLoaded(l))
      .catch((e) => !cancelled && setError(e?.message || String(e)))
    return () => {
      cancelled = true
    }
  }, [source])

  // The plan is computed ONCE from the data as it was when the dialog opened.
  const plan = useMemo(
    () => (loaded ? loaded.plan(loaded.data, snapshot, newId) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded, snapshot],
  )
  const partWrites = useMemo(() => {
    if (!plan) return []
    return plan.parts.map((p) => {
      if (p.kind === 'fill') {
        const w = familyWrites(p.items, p.version, fieldChoices)
        return { part: p, writes: { creates: w.creates, updates: w.updates, deletes: [] }, counts: fillCounts(p.items) }
      }
      const pick = (prefix, obj) =>
        Object.fromEntries(Object.entries(obj).filter(([k]) => k.startsWith(`${prefix}|`)).map(([k, v]) => [k.slice(prefix.length + 1), v]))
      const w = buildImportWrites(p.adapter, p.plan, { conflicts: pick(p.id, conflicts), missing: pick(p.id, missing) })
      return { part: p, writes: w, counts: w.counts }
    })
  }, [plan, conflicts, missing, fieldChoices])
  const totals = partWrites.reduce(
    (t, { writes }) => ({ c: t.c + writes.creates.length, u: t.u + writes.updates.length, d: t.d + writes.deletes.length }),
    { c: 0, u: 0, d: 0 },
  )
  const total = totals.c + totals.u + totals.d
  const toggle = (k, dflt = false) => setOpen((o) => ({ ...o, [k]: !(o[k] ?? dflt) }))
  const isOpen = (k, dflt = false) => open[k] ?? dflt

  async function confirm() {
    setPhase('applying')
    try {
      const logs = plan.files.map((f) => ({
        target: f.partIds.join(','),
        file: f.file,
        version: f.version,
        counts: {
          sections: Object.fromEntries(
            partWrites.filter((pw) => f.partIds.includes(pw.part.id)).map((pw) => [pw.part.id, logCounts(pw.counts)]),
          ),
        },
      }))
      const made = await applySeedBundle({ parts: partWrites.map((pw) => ({ table: pw.part.table, writes: pw.writes })), logs })
      setResult(made)
      setPhase('done')
    } catch (e) {
      setError(e?.message || String(e))
      setPhase('preview')
    }
  }

  const files = source.files
  return (
    <div className="modal-scrim" onMouseDown={phase === 'applying' ? undefined : onClose}>
      <div className="modal seed-import seed-bundle" role="dialog" aria-label="Import aus Quelle" onMouseDown={(e) => e.stopPropagation()}>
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
            Quelle{' '}
            {(source.shownFiles || files).map((f, i) => (
              <span key={f}>
                {i > 0 && ', '}
                <code>
                  {source.folder}/{f}
                </code>
              </span>
            ))}
            {plan && ` · Version ${plan.files.map((f) => f.version || '—').join(', ')}`} · Ziel: Projekt <b>{activeProject?.name}</b>
          </p>
          {error && (
            <p className="si-error">
              <AlertTriangle size={14} /> {error}
            </p>
          )}
          {!plan && !error && (
            <p className="hint">
              <Loader2 className="spin" size={14} /> Quelle wird gelesen …
            </p>
          )}

          {plan && phase !== 'done' && (
            <>
              <p className="hint">Vorschau — es wird nichts geschrieben, bis du den Import bestätigst.</p>
              <table className="sm-overview">
                <thead>
                  <tr>
                    <th>Bereich</th>
                    <th>neu</th>
                    <th>geändert</th>
                    <th>unverändert</th>
                    <th>Konflikt</th>
                    <th>sonst</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.parts.map((p) => {
                    const c = p.kind === 'fill' ? fillCounts(p.items) : p.plan.counts
                    return (
                      <tr key={p.id} data-section={p.id}>
                        <th>{p.label}</th>
                        <td>{c.neu}</td>
                        <td>{p.kind === 'fill' ? c.ergaenzt : c.geaendert}</td>
                        <td>{c.unveraendert}</td>
                        <td className={c.konflikt ? 'warn' : ''}>{c.konflikt}</td>
                        <td>
                          {[c.nicht_mehr ? `${c.nicht_mehr} nicht mehr in der Quelle` : '', c.uebersprungen ? `${c.uebersprungen} übersprungen` : '']
                            .filter(Boolean)
                            .join(', ')}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>

              {plan.parts.map((p) =>
                p.kind === 'fill' ? (
                  <FillPart key={p.id} part={p} fieldChoices={fieldChoices} setFieldChoices={setFieldChoices} />
                ) : (
                  <section className="sm-section" key={p.id} data-section={p.id}>
                    <h4>{p.label}</h4>
                    <Collapsible
                      title={STATUS_LABELS.konflikt}
                      testId="konflikt"
                      count={p.plan.counts.konflikt}
                      open={isOpen(`${p.id}:konflikt`, true)}
                      onToggle={() => toggle(`${p.id}:konflikt`, true)}
                      tone="warn"
                    >
                      <p className="hint">
                        In der App geändert und in der Quelle auch. Unentschiedene werden übersprungen und beim nächsten
                        Import wieder gefragt.
                      </p>
                      <div className="si-bulk">
                        Alle:
                        {CHOICES.map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            className="toggle sm"
                            onClick={() =>
                              setConflicts((c) => ({
                                ...c,
                                ...Object.fromEntries(p.plan.items.filter((i) => i.status === 'konflikt').map((i) => [`${p.id}|${i.key}`, k])),
                              }))
                            }
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {p.plan.items
                        .filter((i) => i.status === 'konflikt')
                        .slice(0, LIST_LIMIT)
                        .map((it) => {
                          const ck = `${p.id}|${it.key}`
                          const choice = conflicts[ck] || 'skip'
                          const diffs = compareFields(p.adapter, it.row, it.mapped).filter((d) => d.differs)
                          const showDiff = diffOpen[ck] ?? true
                          return (
                            <div className="si-conflict" key={it.key} data-key={it.key}>
                              <div className="si-conflict-head">
                                <span className="si-label">{p.adapter.describe(it.mapped)}</span>
                                {it.unlinked && <span className="badge small">in der App angelegt</span>}
                                <div className="seg si-choice" role="radiogroup">
                                  {CHOICES.map(([k, label]) => (
                                    <button
                                      key={k}
                                      type="button"
                                      role="radio"
                                      aria-checked={choice === k}
                                      className={`seg-btn ${choice === k ? 'on' : ''}`}
                                      onClick={() => setConflicts((c) => ({ ...c, [ck]: k }))}
                                    >
                                      {label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <button type="button" className="si-diff-toggle" onClick={() => setDiffOpen((d) => ({ ...d, [ck]: !showDiff }))}>
                                {showDiff ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                {diffs.map((d) => d.label).join(', ')}
                              </button>
                              {showDiff &&
                                diffs.map((d) =>
                                  (p.adapter.diffFields || []).includes(d.field) ? (
                                    <div key={d.field} className="sb-field-diff">
                                      <div className="sm-flabel">{d.label}</div>
                                      <LineDiff mine={d.mine} theirs={d.seed} />
                                    </div>
                                  ) : (
                                    <table className="si-diff" key={d.field}>
                                      <tbody>
                                        <tr>
                                          <th>{d.label}</th>
                                          <td className={choice === 'mine' ? 'chosen' : ''}>{short(d.mine)}</td>
                                          <td className={choice === 'new' ? 'chosen' : ''}>{short(d.seed)}</td>
                                        </tr>
                                      </tbody>
                                    </table>
                                  ),
                                )}
                            </div>
                          )
                        })}
                    </Collapsible>

                    <Collapsible
                      title={STATUS_LABELS.nicht_mehr}
                      testId="nicht_mehr"
                      count={p.plan.counts.nicht_mehr}
                      open={isOpen(`${p.id}:missing`, true)}
                      onToggle={() => toggle(`${p.id}:missing`, true)}
                      tone="warn"
                    >
                      <p className="hint">Stehen nicht mehr in der Quelle — werden nie automatisch gelöscht.</p>
                      {p.plan.missing.slice(0, LIST_LIMIT).map((m) => {
                        const mk = `${p.id}|${m.row.id}`
                        const choice = missing[mk] || 'keep'
                        return (
                          <div className="si-row" key={m.row.id} data-key={m.key}>
                            <span className="si-label">{p.adapter.describe(m.row)}</span>
                            <div className="seg si-choice">
                              {[
                                ['keep', 'Behalten'],
                                ['delete', 'Löschen'],
                              ].map(([k, label]) => (
                                <button key={k} type="button" className={`seg-btn ${choice === k ? 'on' : ''}`} onClick={() => setMissing((s) => ({ ...s, [mk]: k }))}>
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </Collapsible>

                    {['neu', 'geaendert', 'unveraendert'].map((st) => {
                      const list = p.plan.items.filter((i) => i.status === st)
                      return (
                        <Collapsible
                          key={st}
                          title={STATUS_LABELS[st]}
                          testId={st}
                          count={list.length}
                          open={isOpen(`${p.id}:${st}`)}
                          onToggle={() => toggle(`${p.id}:${st}`)}
                        >
                          <ul className={`si-list ${st === 'unveraendert' ? 'dim' : ''}`}>
                            {list.slice(0, LIST_LIMIT).map((it) => (
                              <li key={it.key}>{p.adapter.describe(it.mapped)}</li>
                            ))}
                            {list.length > LIST_LIMIT && <li className="sm-dim">… und {list.length - LIST_LIMIT} weitere</li>}
                          </ul>
                        </Collapsible>
                      )
                    })}
                  </section>
                ),
              )}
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
          {seedImports.some((l) => files.includes(l.seed_file)) && (
            <details className="si-log">
              <summary>Importprotokoll</summary>
              <ImportLog rows={seedImports.filter((l) => files.includes(l.seed_file)).slice(0, 10)} />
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
                {!plan
                  ? ''
                  : total === 0
                    ? 'Nichts zu schreiben — alles aktuell.'
                    : `Wird geschrieben: ${totals.c} neu · ${totals.u} aktualisiert · ${totals.d} gelöscht`}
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

function fillCounts(items) {
  const c = { neu: 0, ergaenzt: 0, unveraendert: 0, konflikt: 0, uebersprungen: 0 }
  for (const it of items) c[it.status] = (c[it.status] || 0) + 1
  return c
}
function logCounts(c) {
  const out = {}
  for (const [k, v] of Object.entries(c || {})) if (v) out[k === 'nicht_mehr' ? 'nicht_mehr_in_quelle' : k] = v
  return out
}

// Fill-only part (e.g. Familiensterne): the author's value is never replaced.
function FillPart({ part, fieldChoices, setFieldChoices }) {
  return (
    <section className="sm-section" data-section={part.id}>
      <h4>{part.label}</h4>
      <ul className="sm-list">
        {part.items.map((it) => {
          const f = it.fields[0]
          return (
            <li className={`sm-item ${it.status}`} key={it.key} data-key={it.key}>
              <span className="sm-name">{it.rec.name}</span>{' '}
              {it.status === 'uebersprungen' ? (
                <span className="sm-detail sm-dim">— übersprungen: {it.reason}</span>
              ) : f.action === 'fill' || f.action === 'update' ? (
                <span className="sm-detail">
                  — Familiensterne: <b>{f.show}</b> (Feld war leer)
                </span>
              ) : f.action === 'conflict' ? (
                <span className="sm-detail">
                  — von dir geändert, in der Quelle auch:{' '}
                  <span className="seg si-choice">
                    {[
                      ['mine', 'Meine behalten'],
                      ['new', 'Neue übernehmen'],
                    ].map(([k, l]) => (
                      <button
                        key={k}
                        type="button"
                        className={`seg-btn ${(fieldChoices[`${it.key}|${f.path}`] || 'mine') === k ? 'on' : ''}`}
                        onClick={() => setFieldChoices((c) => ({ ...c, [`${it.key}|${f.path}`]: k }))}
                      >
                        {l}
                      </button>
                    ))}
                  </span>
                </span>
              ) : f.action === 'keep' ? (
                <span className="sm-kept">— bleibt deins (schon gesetzt)</span>
              ) : (
                <span className="sm-detail sm-dim">— unverändert ({f.show})</span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
