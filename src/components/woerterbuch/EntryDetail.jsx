import { useMemo, useState } from 'react'
import { Marked } from 'marked'
import { Pencil, Trash2, Plus, Check, X, ArrowLeft, AlertTriangle, User, MapPin, Map as MapIcon } from 'lucide-react'
import { useStore } from '../../state/store.jsx'
import { escapeHtml } from '../../lib/hashlinks.js'
import { isEditedSinceImport } from '../../lib/seedImport.js'
import {
  KIND_LABELS,
  KINDS,
  REGISTER_LABELS,
  TEMPLATE_NAMES,
  groupForms,
  templateLabel,
  normalizeRoot,
  rootCollisions,
  phraseParts,
  resolveNameLinks,
  LEXICON_SEED,
  cleanForm,
} from '../../lib/woerterbuch.js'

const md = new Marked({ gfm: true, breaks: true })
// Notes are author/seed Markdown; raw HTML in them is shown as text.
md.use({ renderer: { html: (token) => escapeHtml(typeof token === 'string' ? token : token?.text || '') } })

export function RegisterBadge({ register }) {
  if (!register) return null
  return <span className={`wb-reg wb-reg-${register}`}>{REGISTER_LABELS[register] || register}</span>
}

// Provenance badges: from the source / changed in the app / made in the app.
export function ProvenanceBadges({ entry }) {
  if (!entry.seed_key) return <span className="badge small wb-prov">in der App angelegt</span>
  const edited = isEditedSinceImport(LEXICON_SEED, entry)
  return (
    <>
      <span className="badge small wb-prov" title={`Schlüssel ${entry.seed_key} · importiert ${entry.imported_at ? new Date(entry.imported_at).toLocaleString('de-DE') : ''}`}>
        Quelle: {entry.seed_file} v{entry.seed_version}
      </span>
      {edited && <span className="badge small wb-edited">in der App geändert</span>}
    </>
  )
}

const EMPTY_FORM = { template: '', pos: '', form: '', meaning: '', register: '', note: '' }

function FormEditRow({ value, onSave, onCancel, isNew }) {
  const [f, setF] = useState({ ...EMPTY_FORM, ...value })
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const canSave = f.form.trim() !== ''
  return (
    <tr className="wb-form-edit">
      <td>
        <select value={f.template} onChange={set('template')} aria-label="Vorlage">
          <option value="">— (sonstige)</option>
          {TEMPLATE_NAMES.map((t) => (
            <option key={t} value={t}>
              {templateLabel(t)}
            </option>
          ))}
          {f.template && !TEMPLATE_NAMES.includes(f.template) && <option value={f.template}>{f.template}</option>}
        </select>
        <input value={f.pos} onChange={set('pos')} placeholder="Wortart" aria-label="Wortart" />
      </td>
      <td>
        <input value={f.form} onChange={set('form')} placeholder="Form" aria-label="Form" autoFocus />
      </td>
      <td>
        <input value={f.meaning} onChange={set('meaning')} placeholder="Bedeutung (EN)" aria-label="Bedeutung" />
        <input value={f.note} onChange={set('note')} placeholder="Hinweis" aria-label="Hinweis" />
      </td>
      <td>
        <select value={f.register} onChange={set('register')} aria-label="Register">
          <option value="">—</option>
          <option value="sacred">sakral</option>
          <option value="common">gemein</option>
        </select>
      </td>
      <td className="wb-form-actions">
        <button type="button" className="icon-btn" title={isNew ? 'Form hinzufügen' : 'Form speichern'} disabled={!canSave} onClick={() => onSave(cleanForm(f))}>
          <Check size={15} />
        </button>
        <button type="button" className="icon-btn" title="Abbrechen" onClick={onCancel}>
          <X size={15} />
        </button>
      </td>
    </tr>
  )
}

function FormsTable({ entry, onChangeForms }) {
  const [editing, setEditing] = useState(null) // form index | 'new' | null
  const groups = useMemo(() => groupForms(entry), [entry])
  const forms = entry.forms || []
  const saveAt = (index, form) => {
    const next = forms.slice()
    if (index === 'new') next.push(form)
    else next[index] = form
    setEditing(null)
    return onChangeForms(next)
  }
  const removeAt = (index) => {
    const f = forms[index]
    if (!window.confirm(`Form „${f.form}“ löschen?`)) return
    return onChangeForms(forms.filter((_, i) => i !== index))
  }
  return (
    <div className="wb-forms">
      <div className="wb-forms-head">
        <h4>Formen ({forms.length})</h4>
        <button type="button" className="toggle sm with-label" onClick={() => setEditing('new')} disabled={editing === 'new'}>
          <Plus size={13} /> Form
        </button>
      </div>
      {(forms.length > 0 || editing === 'new') && (
        <table className="wb-forms-table">
          <thead>
            <tr>
              <th>Vorlage</th>
              <th>Form</th>
              <th>Bedeutung</th>
              <th>Register</th>
              <th aria-label="Aktionen" />
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.template.id} className="wb-tgroup">
              {g.forms.map((f, i) =>
                editing === f.index ? (
                  <FormEditRow key={f.index} value={forms[f.index]} onSave={(nf) => saveAt(f.index, nf)} onCancel={() => setEditing(null)} />
                ) : (
                  <tr key={f.index} data-form={f.form}>
                    <td className="wb-tpl">
                      {i === 0 && (
                        <span
                          className={f.inferred ? 'wb-inferred' : ''}
                          title={f.inferred ? `Aus der Form erkannt (${f.inferred}); in der Quelle ohne Vorlage` : f.template || ''}
                        >
                          {g.label}
                        </span>
                      )}
                      {f.template && templateLabel(f.template) !== g.label && <span className="wb-tpl-raw">{f.template}</span>}
                      {f.pos && <span className="wb-pos">{f.pos}</span>}
                    </td>
                    <td className="wb-form">{f.form}</td>
                    <td>
                      {f.meaning}
                      {f.note && <span className="wb-note"> · {f.note}</span>}
                    </td>
                    <td>
                      <RegisterBadge register={f.register} />
                    </td>
                    <td className="wb-form-actions">
                      <button type="button" className="icon-btn" title="Form bearbeiten" onClick={() => setEditing(f.index)}>
                        <Pencil size={13} />
                      </button>
                      <button type="button" className="icon-btn danger" title="Form löschen" onClick={() => removeAt(f.index)}>
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          ))}
          {editing === 'new' && (
            <tbody>
              <FormEditRow isNew value={EMPTY_FORM} onSave={(nf) => saveAt('new', nf)} onCancel={() => setEditing(null)} />
            </tbody>
          )}
        </table>
      )}
    </div>
  )
}

function NameLinks({ names }) {
  const { characters, places, regions, openCard, openOnMap } = useStore()
  const links = useMemo(() => resolveNameLinks(names, { characters, places, regions }), [names, characters, places, regions])
  if (!links.length) return null
  const Icon = { character: User, place: MapPin, region: MapIcon }
  return (
    <div className="wb-names">
      <h4>Namen aus dieser Wurzel</h4>
      <ul className="chip-list">
        {links.map((l) =>
          l.kind ? (
            <li key={l.name}>
              <button
                type="button"
                className="chip chip-link wb-namelink"
                onClick={() => (l.kind === 'region' ? openOnMap('region', l.id) : openCard(l.kind, l.id))}
                title={l.kind === 'region' ? 'Region auf der Karte zeigen' : 'Karte öffnen'}
              >
                {(() => {
                  const I = Icon[l.kind]
                  return <I size={12} />
                })()}{' '}
                {l.name}
              </button>
            </li>
          ) : (
            <li key={l.name}>
              <span className="chip wb-nameplain" title="Keine passende Karte im Projekt">
                {l.name}
              </span>
            </li>
          ),
        )}
      </ul>
    </div>
  )
}

// ---- edit form for the entry's own fields -------------------------------------

export function EntryEditor({ entry, entries, onSave, onCancel, onOpen, domains, sources }) {
  const isNew = !entry.id
  const phrase0 = phraseParts(entry)
  const [v, setV] = useState({
    kind: entry.kind || 'root',
    root: entry.root || '',
    headword: entry.headword || '',
    gloss: entry.gloss || '',
    gloss_de: entry.gloss_de || '',
    domain: entry.domain || '',
    source: entry.source || '',
    notes: entry.notes || '',
    glossing: phrase0.glossing || phrase0.extraNotes,
    anchor_name: entry.anchor_name || '',
    name_links: (entry.name_links || []).join(', '),
  })
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }))
  const isPhrase = v.kind === 'phrase'
  const rootNorm = normalizeRoot(v.root)
  const collisions = v.kind === 'root' && rootNorm ? rootCollisions(entries, rootNorm, entry.id) : []

  const submit = (e) => {
    e.preventDefault()
    const patch = {
      kind: v.kind,
      root: v.kind === 'root' || v.kind === 'term' || v.kind === 'compound' ? normalizeRoot(v.root) : v.root.trim(),
      headword: v.headword.trim(),
      gloss: v.gloss.trim(),
      gloss_de: v.gloss_de.trim(),
      domain: v.domain.trim(),
      source: v.source.trim(),
      anchor_name: v.anchor_name.trim(),
      name_links: v.name_links.split(',').map((s) => s.trim()).filter(Boolean),
      notes: isPhrase ? (v.glossing.trim() ? `Glossierung: ${v.glossing.trim()}` : '') : v.notes,
    }
    // Only what changed is written (an unchanged save stays unchanged).
    const changed = {}
    for (const [k, val] of Object.entries(patch)) {
      const before = k === 'name_links' ? JSON.stringify(entry.name_links || []) : entry[k] ?? ''
      const after = k === 'name_links' ? JSON.stringify(val) : val
      if (isNew || before !== after) changed[k] = val
    }
    onSave(changed)
  }

  return (
    <form className="wb-editor" onSubmit={submit}>
      <div className="wb-editor-grid">
        <label className="field">
          <span>Art</span>
          <select value={v.kind} onChange={set('kind')}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        {!isPhrase && v.kind !== 'function' && (
          <label className="field">
            <span>Wurzel</span>
            <input value={v.root} onChange={set('root')} placeholder="z. B. N-K-T oder nkt" aria-label="Wurzel" />
          </label>
        )}
        <label className="field wb-wide">
          <span>{isPhrase ? 'Phrase' : 'Stichwort'}</span>
          <input value={v.headword} onChange={set('headword')} aria-label={isPhrase ? 'Phrase' : 'Stichwort'} />
        </label>
        {collisions.length > 0 && (
          <p className="wb-collision wb-wide" role="alert">
            <AlertTriangle size={14} /> Die Wurzel {rootNorm} gibt es schon:{' '}
            {collisions.map((c, i) => (
              <span key={c.id}>
                {i > 0 && ', '}
                <button type="button" className="chip-link" onClick={() => onOpen(c.id)}>
                  {c.headword || c.root} — {c.gloss}
                </button>
              </span>
            ))}
            . Speichern ist trotzdem möglich.
          </p>
        )}
        <label className="field wb-wide">
          <span>{isPhrase ? 'Übersetzung (EN)' : 'Bedeutung (EN)'}</span>
          <input value={v.gloss} onChange={set('gloss')} aria-label="Bedeutung" />
        </label>
        <label className="field wb-wide">
          <span>Bedeutung (DE)</span>
          <input value={v.gloss_de} onChange={set('gloss_de')} placeholder="noch leer" aria-label="Bedeutung deutsch" />
        </label>
        <label className="field">
          <span>{v.kind === 'function' ? 'Kategorie' : 'Bereich'}</span>
          <input value={v.domain} onChange={set('domain')} list="wb-domains" aria-label="Bereich" />
        </label>
        <label className="field">
          <span>Quelle</span>
          <input value={v.source} onChange={set('source')} list="wb-sources" aria-label="Quelle" />
        </label>
        {isPhrase ? (
          <label className="field wb-wide">
            <span>Glossierung</span>
            <textarea rows={3} value={v.glossing} onChange={set('glossing')} aria-label="Glossierung" />
          </label>
        ) : (
          <>
            <label className="field">
              <span>Ankername</span>
              <input value={v.anchor_name} onChange={set('anchor_name')} aria-label="Ankername" />
            </label>
            <label className="field">
              <span>Namen (kommagetrennt)</span>
              <input value={v.name_links} onChange={set('name_links')} aria-label="Namen" />
            </label>
            <label className="field wb-wide">
              <span>Notizen (Markdown)</span>
              <textarea rows={6} value={v.notes} onChange={set('notes')} aria-label="Notizen" />
            </label>
          </>
        )}
      </div>
      <datalist id="wb-domains">
        {domains.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <datalist id="wb-sources">
        {sources.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <div className="wb-editor-actions">
        <button type="button" className="toggle" onClick={onCancel}>
          Abbrechen
        </button>
        <button type="submit" className="toggle primary" disabled={!v.headword.trim() && !v.root.trim()}>
          {isNew ? 'Anlegen' : 'Speichern'}
        </button>
      </div>
    </form>
  )
}

// ---- the detail pane ---------------------------------------------------------------

export default function EntryDetail({ entry, entries, domains, sources, onBack, onOpen }) {
  const { updateLexiconEntry, deleteLexiconEntry } = useStore()
  const [editing, setEditing] = useState(false)
  const notesHtml = useMemo(() => (entry.notes && entry.kind !== 'phrase' ? md.parse(entry.notes) : ''), [entry.notes, entry.kind])
  const phrase = entry.kind === 'phrase' ? phraseParts(entry) : null

  const remove = async () => {
    if (!window.confirm(`Eintrag „${entry.headword || entry.root}“ löschen?`)) return
    await deleteLexiconEntry(entry.id)
    onBack(true)
  }

  return (
    <article className="wb-detail-inner" data-entry={entry.seed_key || entry.id}>
      <button type="button" className="toggle sm with-label wb-back" onClick={() => onBack(false)}>
        <ArrowLeft size={13} /> Liste
      </button>
      <header className="wb-detail-head">
        <div>
          <h3 className="wb-headword">{entry.headword || entry.root || '—'}</h3>
          <div className="wb-subline">
            <span className="badge small">{KIND_LABELS[entry.kind] || entry.kind}</span>
            {entry.root && <span className="wb-root">{entry.root}</span>}
            <ProvenanceBadges entry={entry} />
          </div>
        </div>
        {!editing && (
          <div className="wb-detail-actions">
            <button type="button" className="toggle sm with-label" onClick={() => setEditing(true)}>
              <Pencil size={13} /> Bearbeiten
            </button>
            <button type="button" className="icon-btn danger" title="Eintrag löschen" onClick={remove}>
              <Trash2 size={15} />
            </button>
          </div>
        )}
      </header>

      {editing ? (
        <EntryEditor
          entry={entry}
          entries={entries}
          domains={domains}
          sources={sources}
          onOpen={onOpen}
          onCancel={() => setEditing(false)}
          onSave={async (patch) => {
            if (Object.keys(patch).length) await updateLexiconEntry(entry.id, patch)
            setEditing(false)
          }}
        />
      ) : (
        <>
          {phrase ? (
            <dl className="wb-facts wb-phrase">
              <dt>Phrase</dt>
              <dd className="wb-phrase-text">{phrase.phrase}</dd>
              <dt>Glossierung</dt>
              <dd className="wb-glossing">{phrase.glossing || '—'}</dd>
              <dt>Übersetzung</dt>
              <dd>{phrase.translation || '—'}</dd>
              {entry.gloss_de && (
                <>
                  <dt>Deutsch</dt>
                  <dd>{entry.gloss_de}</dd>
                </>
              )}
              {phrase.extraNotes && (
                <>
                  <dt>Notizen</dt>
                  <dd>{phrase.extraNotes}</dd>
                </>
              )}
            </dl>
          ) : (
            <dl className="wb-facts">
              <dt>Bedeutung</dt>
              <dd className="wb-gloss">{entry.gloss || '—'}</dd>
              {entry.gloss_de && (
                <>
                  <dt>Deutsch</dt>
                  <dd>{entry.gloss_de}</dd>
                </>
              )}
            </dl>
          )}
          <dl className="wb-facts wb-facts-small">
            {entry.domain && (
              <>
                <dt>{entry.kind === 'function' ? 'Kategorie' : entry.kind === 'phrase' ? 'Anlass' : 'Bereich'}</dt>
                <dd>{entry.domain}</dd>
              </>
            )}
            {entry.source && (
              <>
                <dt>Quelle</dt>
                <dd>{entry.source}</dd>
              </>
            )}
            {entry.anchor_name && (
              <>
                <dt>Ankername</dt>
                <dd>{entry.anchor_name}</dd>
              </>
            )}
          </dl>
        </>
      )}

      {entry.kind !== 'phrase' && (
        <FormsTable entry={entry} onChangeForms={(forms) => updateLexiconEntry(entry.id, { forms })} />
      )}

      {!editing && notesHtml && (
        <div className="wb-notes markdown">
          <h4>Notizen</h4>
          <div dangerouslySetInnerHTML={{ __html: notesHtml }} />
        </div>
      )}
      {!editing && <NameLinks names={entry.name_links || []} />}
    </article>
  )
}
