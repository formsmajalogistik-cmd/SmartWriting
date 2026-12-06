import { useEffect, useMemo, useState } from 'react'
import { X, Loader2, ChevronDown, ChevronRight, Check, AlertTriangle, FileJson } from 'lucide-react'
import { useStore } from '../state/store.jsx'
import { planSeedImport, buildImportWrites, compareFields, STATUS_LABELS } from '../lib/seedImport.js'
import { ImportCounts, ImportLog } from './SeedImportLog.jsx'

// Generic seed import: load a seed file, show a PREVIEW (neu / geändert /
// unverändert / Konflikt / nicht mehr in der Quelle) and write NOTHING until
// the author confirms. Conflicts are decided per record (keep mine / take new /
// skip); records gone from the source are kept unless the author deletes them.

const CONFLICT_CHOICES = [
  ['mine', 'Meine behalten'],
  ['new', 'Neue übernehmen'],
  ['skip', 'Überspringen'],
]

function FieldValue({ value }) {
  if (Array.isArray(value)) {
    if (!value.length) return <span className="si-empty">—</span>
    if (typeof value[0] === 'object') {
      return (
        <ul className="si-forms">
          {value.map((f, i) => (
            <li key={i}>
              <b>{f.form}</b> — {f.meaning}
              {f.register ? ` [${f.register}]` : ''}
              {f.template ? ` (${f.template})` : ''}
              {f.note ? ` · ${f.note}` : ''}
            </li>
          ))}
        </ul>
      )
    }
    return <span>{value.join(', ')}</span>
  }
  if (value === '' || value == null) return <span className="si-empty">—</span>
  return <span className="si-text">{String(value)}</span>
}

function Section({ status, count, open, onToggle, children, tone }) {
  if (!count) return null
  return (
    <section className={`si-section ${tone || ''}`}>
      <button type="button" className="si-section-head" onClick={onToggle} aria-expanded={open}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <span>{STATUS_LABELS[status]}</span>
        <span className="si-count">{count}</span>
      </button>
      {open && <div className="si-section-body">{children}</div>}
    </section>
  )
}

export default function SeedImportDialog({ source, existingRows, onClose }) {
  const { applySeedImport, activeProject, seedImports } = useStore()
  const adapter = source.adapter
  const [seed, setSeed] = useState(null)
  const [error, setError] = useState(null)
  const [plan, setPlan] = useState(null)
  const [conflicts, setConflicts] = useState({}) // key → 'mine' | 'new' | 'skip'
  const [missing, setMissing] = useState({}) // row id → 'keep' | 'delete'
  const [open, setOpen] = useState({ konflikt: true, nicht_mehr: true })
  const [diffOpen, setDiffOpen] = useState({})
  const [phase, setPhase] = useState('preview') // preview | applying | done
  const [result, setResult] = useState(null)

  useEffect(() => {
    let cancelled = false
    source
      .load()
      .then((json) => {
        if (cancelled) return
        setSeed(json)
        // The preview is computed ONCE from the rows as they are now.
        setPlan(planSeedImport(adapter, json, existingRows))
      })
      .catch((e) => !cancelled && setError(e?.message || String(e)))
    return () => {
      cancelled = true
    }
    // existingRows deliberately read once: the preview must not shift under you.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])

  const writes = useMemo(
    () => (plan ? buildImportWrites(adapter, plan, { conflicts, missing }) : null),
    [adapter, plan, conflicts, missing],
  )
  const itemsOf = (status) => (plan ? plan.items.filter((i) => i.status === status) : [])
  const toggle = (k) => setOpen((o) => ({ ...o, [k]: !o[k] }))
  const setAllConflicts = (choice) =>
    setConflicts(Object.fromEntries(itemsOf('konflikt').map((i) => [i.key, choice])))

  const writeCount = writes ? writes.creates.length + writes.updates.length + writes.deletes.length : 0
  const recentLog = seedImports.filter((l) => l.seed_file === adapter.file).slice(0, 5)

  async function confirm() {
    setPhase('applying')
    try {
      const log = await applySeedImport({
        table: adapter.table,
        file: plan.file,
        version: plan.version,
        writes,
        counts: writes.counts,
      })
      setResult(log)
      setPhase('done')
    } catch (e) {
      setError(e?.message || String(e))
      setPhase('preview')
    }
  }

  return (
    <div className="modal-scrim" onMouseDown={phase === 'applying' ? undefined : onClose}>
      <div className="modal seed-import" role="dialog" aria-label="Import aus Quelle" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>
            <FileJson size={16} /> Import: {adapter.label}
          </h3>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen" disabled={phase === 'applying'}>
            <X size={18} />
          </button>
        </div>

        <div className="si-body">
          <p className="si-meta">
            Quelle <code>{source.folder}/{adapter.file}</code>
            {plan && <> · Version {plan.version || '—'}</>} · Ziel: Projekt <b>{activeProject?.name}</b>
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
              <div className="si-counts" aria-label="Vorschau">
                {['neu', 'geaendert', 'unveraendert', 'konflikt', 'nicht_mehr'].map((k) => (
                  <span key={k} className={`si-chip si-${k} ${plan.counts[k] ? '' : 'zero'}`}>
                    <b>{plan.counts[k]}</b> {STATUS_LABELS[k]}
                  </span>
                ))}
              </div>
              <p className="hint">Vorschau — es wird nichts geschrieben, bis du den Import bestätigst.</p>
              {plan.duplicates.length > 0 && (
                <p className="si-warn">
                  <AlertTriangle size={14} /> {plan.duplicates.length} Einträge tragen denselben Quellschlüssel
                  doppelt; berücksichtigt wird jeweils der erste.
                </p>
              )}

              <Section status="konflikt" count={plan.counts.konflikt} open={open.konflikt} onToggle={() => toggle('konflikt')} tone="warn">
                <p className="hint">
                  Diese Einträge wurden in der App geändert und haben sich auch in der Quelle geändert. Wähle pro
                  Eintrag; unentschiedene werden übersprungen und beim nächsten Import wieder gefragt.
                </p>
                <div className="si-bulk">
                  Alle:
                  {CONFLICT_CHOICES.map(([k, label]) => (
                    <button key={k} type="button" className="toggle sm" onClick={() => setAllConflicts(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                {itemsOf('konflikt').map((it) => {
                  const choice = conflicts[it.key] || 'skip'
                  const diff = compareFields(adapter, it.row, it.mapped)
                  const changed = diff.filter((d) => d.differs)
                  const showDiff = diffOpen[it.key] ?? true
                  return (
                    <div className="si-conflict" key={it.key} data-key={it.key}>
                      <div className="si-conflict-head">
                        <span className="si-label">{adapter.describe(it.mapped)}</span>
                        {it.unlinked && <span className="badge small">in der App angelegt</span>}
                        <div className="seg si-choice" role="radiogroup" aria-label={`Entscheidung für ${it.key}`}>
                          {CONFLICT_CHOICES.map(([k, label]) => (
                            <button
                              key={k}
                              type="button"
                              role="radio"
                              aria-checked={choice === k}
                              className={`seg-btn ${choice === k ? 'on' : ''}`}
                              onClick={() => setConflicts((c) => ({ ...c, [it.key]: k }))}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button type="button" className="si-diff-toggle" onClick={() => setDiffOpen((d) => ({ ...d, [it.key]: !showDiff }))}>
                        {showDiff ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        {changed.length} {changed.length === 1 ? 'Feld unterscheidet' : 'Felder unterscheiden'} sich:{' '}
                        {changed.map((d) => d.label).join(', ')}
                      </button>
                      {showDiff && (
                        <table className="si-diff">
                          <thead>
                            <tr>
                              <th>Feld</th>
                              <th className={choice === 'mine' ? 'chosen' : ''}>In der App (meine)</th>
                              <th className={choice === 'new' ? 'chosen' : ''}>Neu aus der Quelle</th>
                            </tr>
                          </thead>
                          <tbody>
                            {changed.map((d) => (
                              <tr key={d.field}>
                                <th>{d.label}</th>
                                <td className={choice === 'mine' ? 'chosen' : ''}>
                                  <FieldValue value={d.mine} />
                                </td>
                                <td className={choice === 'new' ? 'chosen' : ''}>
                                  <FieldValue value={d.seed} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )
                })}
              </Section>

              <Section status="nicht_mehr" count={plan.counts.nicht_mehr} open={open.nicht_mehr} onToggle={() => toggle('nicht_mehr')} tone="warn">
                <p className="hint">
                  Diese Einträge stammen aus der Quelle, stehen dort aber nicht mehr. Sie werden nie automatisch
                  gelöscht — standardmäßig bleiben sie erhalten.
                </p>
                {plan.missing.map((m) => {
                  const choice = missing[m.row.id] || 'keep'
                  return (
                    <div className="si-row" key={m.row.id} data-key={m.key}>
                      <span className="si-label">{adapter.describe(m.row)}</span>
                      <div className="seg si-choice">
                        {[
                          ['keep', 'Behalten'],
                          ['delete', 'Löschen'],
                        ].map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            className={`seg-btn ${choice === k ? 'on' : ''} ${k === 'delete' && choice === k ? 'danger' : ''}`}
                            onClick={() => setMissing((s) => ({ ...s, [m.row.id]: k }))}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </Section>

              <Section status="neu" count={plan.counts.neu} open={open.neu} onToggle={() => toggle('neu')}>
                <ul className="si-list">
                  {itemsOf('neu').map((it) => (
                    <li key={it.key}>{adapter.describe(it.mapped)}</li>
                  ))}
                </ul>
              </Section>

              <Section status="geaendert" count={plan.counts.geaendert} open={open.geaendert} onToggle={() => toggle('geaendert')}>
                <ul className="si-list">
                  {itemsOf('geaendert').map((it) => (
                    <li key={it.key}>
                      {adapter.describe(it.mapped)}
                      <span className="si-fields">
                        {' '}
                        —{' '}
                        {compareFields(adapter, it.row, it.mapped)
                          .filter((d) => d.differs)
                          .map((d) => d.label)
                          .join(', ')}
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>

              <Section status="unveraendert" count={plan.counts.unveraendert} open={open.unveraendert} onToggle={() => toggle('unveraendert')}>
                <ul className="si-list dim">
                  {itemsOf('unveraendert').map((it) => (
                    <li key={it.key}>{adapter.describe(it.mapped)}</li>
                  ))}
                </ul>
              </Section>
            </>
          )}

          {phase === 'done' && result && (
            <div className="si-done">
              <p>
                <Check size={16} /> Import abgeschlossen.
              </p>
              <ImportCounts counts={result.counts} />
            </div>
          )}

          {recentLog.length > 0 && (
            <details className="si-log">
              <summary>Importprotokoll ({recentLog.length})</summary>
              <ImportLog rows={recentLog} />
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
                  : writeCount === 0
                    ? 'Nichts zu schreiben — alles aktuell.'
                    : `Wird geschrieben: ${writes.creates.length} neu · ${writes.updates.length} aktualisiert · ${writes.deletes.length} gelöscht`}
              </span>
              <button type="button" className="toggle" onClick={onClose} disabled={phase === 'applying'}>
                Abbrechen
              </button>
              <button
                type="button"
                className="toggle primary si-confirm"
                onClick={confirm}
                disabled={!plan || writeCount === 0 || phase === 'applying'}
              >
                {phase === 'applying' ? <Loader2 className="spin" size={14} /> : null} Import ausführen
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export { ImportCounts, ImportLog } from './SeedImportLog.jsx'
