import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Plus, FolderPlus, FileJson, Pencil, Eye, Trash2, ArrowUp, ArrowDown, ArrowLeft, List, X } from 'lucide-react'
import { useStore } from '../state/store.jsx'
import { renderDoc, groupDocs, reorderWithin, slugify, LIBRARY_SEED } from '../lib/library.js'
import { isEditedSinceImport } from '../lib/seedImport.js'
import { bundleSourceFor } from '../lib/seedSources.js'
import SeedBundleDialog from './SeedBundleDialog.jsx'

// WISSEN — the project's library of reference documents. Grouped by category;
// a reading view with a table of contents at the fixed page width of the
// writing column; a Markdown edit mode with autosave (like chapters, minus the
// chapter metadata). Document content stays English.

const SAVE_DELAY = 600

function DocReader({ doc, focusAnchor, onAnchorDone }) {
  const { html, toc } = useMemo(() => renderDoc(doc.body), [doc.body])
  const pageRef = useRef(null)
  const [tocOpen, setTocOpen] = useState(false)
  const jump = useCallback((id) => {
    const el = pageRef.current?.querySelector(`#${CSS.escape(id)}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      el.classList.add('doc-flash')
      setTimeout(() => el.classList.remove('doc-flash'), 1400)
    }
    setTocOpen(false)
  }, [])
  useEffect(() => {
    if (!focusAnchor) return
    const t = setTimeout(() => {
      jump(focusAnchor)
      onAnchorDone()
    }, 60)
    return () => clearTimeout(t)
  }, [focusAnchor, jump, onAnchorDone])
  // In-page links (#anchor) scroll inside the reading pane.
  const onClick = (e) => {
    const a = e.target.closest('a[href^="#"]')
    if (!a) return
    e.preventDefault()
    jump(decodeURIComponent(a.getAttribute('href').slice(1)))
  }
  const tocList = toc.filter((h) => h.level >= 2 && h.level <= 3)
  return (
    <div className="doc-reader">
      {tocList.length > 0 && (
        <nav className={`doc-toc ${tocOpen ? 'open' : ''}`} aria-label="Inhalt">
          <button type="button" className="doc-toc-toggle" onClick={() => setTocOpen((o) => !o)}>
            <List size={14} /> Inhalt ({tocList.length})
          </button>
          <ol>
            {tocList.map((h) => (
              <li key={h.id} className={`toc-l${h.level}`}>
                <a href={`#${h.id}`} onClick={(e) => (e.preventDefault(), jump(h.id))}>
                  {h.text}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <article ref={pageRef} className="doc-page markdown doc-markdown" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}

function DocEditor({ doc, categories }) {
  const { updateLoreDoc } = useStore()
  const [body, setBody] = useState(doc.body ?? '')
  const [saved, setSaved] = useState(true)
  const [preview, setPreview] = useState(false)
  const timer = useRef(null)
  const pending = useRef(null)
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    if (pending.current != null) {
      const text = pending.current
      pending.current = null
      return updateLoreDoc(doc.id, { body: text }).then(() => setSaved(true))
    }
    return null
  }, [doc.id, updateLoreDoc])
  useEffect(() => () => void flush(), [flush]) // save on leave
  const onChange = (e) => {
    const v = e.target.value
    setBody(v)
    setSaved(false)
    pending.current = v
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY)
  }
  const html = useMemo(() => (preview ? renderDoc(body).html : ''), [preview, body])
  return (
    <div className="doc-editor">
      <div className="doc-edit-fields">
        <label className="field">
          <span>Titel</span>
          <input defaultValue={doc.title} aria-label="Titel" onBlur={(e) => e.target.value.trim() && e.target.value !== doc.title && updateLoreDoc(doc.id, { title: e.target.value.trim() })} />
        </label>
        <label className="field">
          <span>Kategorie</span>
          <select value={doc.category || ''} aria-label="Kategorie" onChange={(e) => updateLoreDoc(doc.id, { category: e.target.value })}>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            <option value="">ohne Kategorie</option>
          </select>
        </label>
        <span className="save-state doc-save-state">{saved ? 'gespeichert' : 'speichert …'}</span>
        <button type="button" className={`toggle sm with-label ${preview ? 'on' : ''}`} onClick={() => setPreview((p) => !p)}>
          <Eye size={13} /> Vorschau
        </button>
      </div>
      <div className={`doc-edit-body ${preview ? 'split' : ''}`}>
        <textarea className="editor-textarea doc-textarea" value={body} onChange={onChange} onBlur={flush} spellCheck lang="en" aria-label="Dokumenttext (Markdown)" />
        {preview && <article className="doc-page markdown doc-markdown doc-preview" dangerouslySetInnerHTML={{ __html: html }} />}
      </div>
    </div>
  )
}

export default function WissenView() {
  const { loreDocs, loreCategories, setLoreCategories, createLoreDoc, deleteLoreDoc, reorderLoreDocs, loreFocus, consumeLoreFocus } = useStore()
  const [selectedId, setSelectedId] = useState(null)
  const [mode, setMode] = useState('read')
  const [anchor, setAnchor] = useState(null)
  const [importing, setImporting] = useState(false)
  const source = bundleSourceFor('wissen')
  const groups = useMemo(() => groupDocs(loreDocs, loreCategories), [loreDocs, loreCategories])
  const categories = useMemo(() => groups.map((g) => g.category).filter(Boolean), [groups])
  const doc = loreDocs.find((d) => d.id === selectedId) || null

  useEffect(() => {
    if (!loreFocus) return
    if (loreDocs.some((d) => d.id === loreFocus.id)) {
      setSelectedId(loreFocus.id)
      setMode('read')
      setAnchor(loreFocus.anchor || null)
    }
    consumeLoreFocus()
  }, [loreFocus, loreDocs, consumeLoreFocus])

  const addCategory = async () => {
    const name = window.prompt('Name der neuen Kategorie:')?.trim()
    if (!name) return
    if (categories.includes(name)) return
    await setLoreCategories([...categories, name])
  }
  const removeCategory = async (cat) => {
    await setLoreCategories(categories.filter((c) => c !== cat))
  }
  const addDoc = async (category) => {
    const title = window.prompt('Titel des neuen Dokuments:')?.trim()
    if (!title) return
    let slug = slugify(title)
    const taken = new Set(loreDocs.map((d) => d.slug))
    for (let n = 2; taken.has(slug); n++) slug = `${slugify(title)}-${n}`
    const cat = category ?? (doc?.category || categories[0] || '')
    const order = loreDocs.filter((d) => (d.category || '') === cat).reduce((m, d) => Math.max(m, (d.sort_order ?? 0) + 1), 0)
    const d = await createLoreDoc({ title, slug, category: cat, body: `# ${title}\n\n`, sort_order: order })
    setSelectedId(d.id)
    setMode('edit')
  }
  const remove = async () => {
    if (!doc || !window.confirm(`Dokument „${doc.title}“ löschen? Das lässt sich nicht rückgängig machen.`)) return
    await deleteLoreDoc(doc.id)
    setSelectedId(null)
  }
  const move = (id, dir) => {
    const updates = reorderWithin(loreDocs, id, dir)
    if (updates.length) reorderLoreDocs(updates)
  }

  return (
    <div className={`wissen-view ${doc ? 'has-doc' : ''}`}>
      <aside className="wissen-nav" aria-label="Dokumente">
        <div className="wissen-nav-head">
          <h2>
            <BookOpen size={17} /> Wissen
          </h2>
          <div className="wissen-actions">
            <button type="button" className="icon-btn" title="Neues Dokument" aria-label="Neues Dokument" onClick={() => addDoc()}>
              <Plus size={16} />
            </button>
            <button type="button" className="icon-btn" title="Neue Kategorie" aria-label="Neue Kategorie" onClick={addCategory}>
              <FolderPlus size={16} />
            </button>
            {source && (
              <button type="button" className="icon-btn wissen-import" title="Aus Quelle importieren" aria-label="Aus Quelle importieren" onClick={() => setImporting(true)}>
                <FileJson size={16} />
              </button>
            )}
          </div>
        </div>
        {loreDocs.length === 0 && (
          <div className="wissen-empty">
            <p className="hint">Noch keine Dokumente.</p>
            {source && (
              <button type="button" className="toggle primary with-label" onClick={() => setImporting(true)}>
                <FileJson size={14} /> Bibliothek importieren …
              </button>
            )}
          </div>
        )}
        {groups.map((g) => (
          <section key={g.category || '—'} className="wissen-group" data-category={g.category}>
            <h3>
              {g.category || 'ohne Kategorie'} <span className="count">{g.docs.length}</span>
              {g.category && (
                <button type="button" className="icon-btn sm" title={`Dokument in „${g.category}“`} aria-label={`Dokument in ${g.category}`} onClick={() => addDoc(g.category)}>
                  <Plus size={13} />
                </button>
              )}
              {g.category && g.docs.length === 0 && (
                <button type="button" className="icon-btn sm" title="Leere Kategorie entfernen" aria-label={`Kategorie ${g.category} entfernen`} onClick={() => removeCategory(g.category)}>
                  <X size={13} />
                </button>
              )}
            </h3>
            <ul>
              {g.docs.map((d, i) => (
                <li key={d.id} className={d.id === selectedId ? 'on' : ''}>
                  <button type="button" className="wissen-doc" data-slug={d.slug} onClick={() => (setSelectedId(d.id), setMode('read'))}>
                    {d.title}
                    {d.seed_key && isEditedSinceImport(LIBRARY_SEED, d) && <span className="wb-edited-mark static" title="in der App geändert"><Pencil size={10} /></span>}
                  </button>
                  <span className="wissen-order">
                    <button type="button" className="icon-btn sm" title="nach oben" aria-label={`${d.title} nach oben`} disabled={i === 0} onClick={() => move(d.id, -1)}>
                      <ArrowUp size={12} />
                    </button>
                    <button type="button" className="icon-btn sm" title="nach unten" aria-label={`${d.title} nach unten`} disabled={i === g.docs.length - 1} onClick={() => move(d.id, 1)}>
                      <ArrowDown size={12} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </aside>

      <main className="wissen-main">
        {!doc ? (
          <p className="hint wissen-pick">Wähle ein Dokument.</p>
        ) : (
          <>
            <header className="wissen-head">
              <button type="button" className="toggle sm with-label wissen-back" onClick={() => setSelectedId(null)}>
                <ArrowLeft size={13} /> Übersicht
              </button>
              <div className="wissen-title">
                <h2>{doc.title}</h2>
                <div className="wb-subline">
                  {doc.category && <span className="badge small">{doc.category}</span>}
                  {doc.source && (
                    <span className="badge small wb-prov">
                      {doc.source}
                      {doc.source_version ? ` · ${doc.source_version}` : ''}
                    </span>
                  )}
                  {doc.seed_key ? (
                    isEditedSinceImport(LIBRARY_SEED, doc) && <span className="badge small wb-edited">in der App geändert</span>
                  ) : (
                    <span className="badge small wb-prov">in der App angelegt</span>
                  )}
                </div>
              </div>
              <div className="wissen-modes">
                <div className="seg">
                  <button type="button" className={`seg-btn ${mode === 'read' ? 'on' : ''}`} onClick={() => setMode('read')}>
                    <Eye size={13} /> Lesen
                  </button>
                  <button type="button" className={`seg-btn ${mode === 'edit' ? 'on' : ''}`} onClick={() => setMode('edit')}>
                    <Pencil size={13} /> Bearbeiten
                  </button>
                </div>
                <button type="button" className="icon-btn danger" title="Dokument löschen" aria-label="Dokument löschen" onClick={remove}>
                  <Trash2 size={15} />
                </button>
              </div>
            </header>
            {mode === 'read' ? (
              <DocReader key={doc.id} doc={doc} focusAnchor={anchor} onAnchorDone={() => setAnchor(null)} />
            ) : (
              <DocEditor key={doc.id} doc={doc} categories={categories} />
            )}
          </>
        )}
      </main>
      {importing && source && <SeedBundleDialog source={source} onClose={() => setImporting(false)} />}
    </div>
  )
}
