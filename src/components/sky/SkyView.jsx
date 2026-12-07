import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Moon, Sun, Eye, Pencil, Undo2, Maximize, ZoomIn, ZoomOut, Star, FileJson, Sparkles } from 'lucide-react'
import { useStore } from '../../state/store.jsx'
import { DEFAULT_DIM, legalBrightness } from '../../lib/sky/brightness.js'
import { validate, bounds, DEFAULT_STEP } from '../../lib/sky/constellations.js'
import { bundleSourceFor } from '../../lib/seedSources.js'
import SkyCanvas from './SkyCanvas.jsx'
import { StarPanel, ConstellationDetail, NamedStars } from './SkyPanels.jsx'
import { constellationLabel } from './skyUtil.js'
import SeedBundleDialog from '../SeedBundleDialog.jsx'

// STERNBILDER — the interactive night sky. Two modes: Ansehen (view; never
// edits) and Bearbeiten (lesser stars only: create / name / link / move /
// brightness / delete, with undo). Code stars and anchors change only in the
// constellation detail.

const SHOW_KEY = 'smartwriting.skyShow'
const loadShow = () => {
  try {
    return { labels: true, anchors: false, pairs: true, names: true, ...JSON.parse(localStorage.getItem(SHOW_KEY) || '{}') }
  } catch {
    return { labels: true, anchors: false, pairs: true, names: true }
  }
}

export default function SkyView() {
  const {
    constellations, skyStars, skyChart, characters,
    createSkyStar, updateSkyStar, deleteSkyStar,
    skyFocus, consumeSkyFocus,
  } = useStore()
  const [mode, setMode] = useState('view')
  const [day, setDay] = useState(false)
  const [show, setShowState] = useState(loadShow)
  const setShow = (k, v) =>
    setShowState((s) => {
      const next = { ...s, [k]: v }
      try {
        localStorage.setItem(SHOW_KEY, JSON.stringify(next))
      } catch {
        /* per-device convenience */
      }
      return next
    })
  const [selectedStarId, setSelectedStarId] = useState(null)
  const [highlightStarId, setHighlightStarId] = useState(null)
  const [conId, setConId] = useState(null)
  const [family, setFamily] = useState('') // constellation id filter
  const [panel, setPanel] = useState(null) // 'named' | null
  const [importing, setImporting] = useState(false)
  const [undo, setUndo] = useState([])
  const canvas = useRef(null)
  const source = bundleSourceFor('sternbilder')
  const step = skyChart?.code_rules?.step_units || DEFAULT_STEP

  const selectedStar = skyStars.find((s) => s.id === selectedStarId) || null
  const con = constellations.find((c) => c.id === conId) || null
  const familyCon = constellations.find((c) => c.id === family) || null
  const familyMembers = useMemo(() => (family ? characters.filter((c) => c.card?.family_constellation_id === family) : []), [family, characters])
  const allValid = useMemo(() => constellations.length > 0 && constellations.every((c) => validate(c, step).ok), [constellations, step])

  const find = useCallback((s) => {
    canvas.current?.centreOn(s.x, s.y, 6)
    setHighlightStarId(s.id)
    setTimeout(() => setHighlightStarId((h) => (h === s.id ? null : h)), 4000)
  }, [])

  // Opened from a character card ("Am Himmel zeigen").
  useEffect(() => {
    if (!skyFocus) return
    if (skyFocus.starId) {
      const s = skyStars.find((x) => x.id === skyFocus.starId)
      if (s) {
        setSelectedStarId(s.id)
        setTimeout(() => find(s), 50)
      }
    } else if (skyFocus.constellationId) {
      const c = constellations.find((x) => x.id === skyFocus.constellationId)
      if (c) {
        setConId(c.id)
        setFamily(c.id)
        const b = bounds(c)
        setTimeout(() => canvas.current?.centreOn((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 4), 50)
      }
    }
    consumeSkyFocus()
  }, [skyFocus, skyStars, constellations, consumeSkyFocus, find])

  // ---- editing (with undo) ----
  const push = (op) => setUndo((u) => [...u.slice(-49), op])
  const onCreateStar = async (x, y) => {
    const s = await createSkyStar({ x, y, brightness: DEFAULT_DIM, origin: 'user' })
    push({ type: 'create', id: s.id, label: 'Stern angelegt' })
    setSelectedStarId(s.id)
    setConId(null)
  }
  const onMoveStar = async (id, to, from) => {
    await updateSkyStar(id, to)
    push({ type: 'move', id, from, label: 'Stern verschoben' })
  }
  const onBrightness = async (star, b) => {
    const from = star.brightness
    await updateSkyStar(star.id, { brightness: legalBrightness(b) })
    push({ type: 'brightness', id: star.id, from, label: 'Helligkeit geändert' })
  }
  const onDelete = async (star) => {
    await deleteSkyStar(star.id)
    push({ type: 'delete', row: star, label: 'Stern gelöscht' })
    setSelectedStarId(null)
  }
  const doUndo = useCallback(async () => {
    const op = undo[undo.length - 1]
    if (!op) return
    setUndo((u) => u.slice(0, -1))
    if (op.type === 'create') {
      await deleteSkyStar(op.id)
      setSelectedStarId((s) => (s === op.id ? null : s))
    } else if (op.type === 'move') await updateSkyStar(op.id, op.from)
    else if (op.type === 'brightness') await updateSkyStar(op.id, { brightness: op.from })
    else if (op.type === 'delete') {
      const { created_at: _c, updated_at: _u, ...row } = op.row
      await createSkyStar(row)
      setSelectedStarId(op.row.id)
    }
  }, [undo, deleteSkyStar, updateSkyStar, createSkyStar])
  useEffect(() => {
    if (mode !== 'edit') return undefined
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/input|textarea/i.test(e.target.tagName)) {
        e.preventDefault()
        doUndo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, doUndo])

  const empty = constellations.length === 0 && skyStars.length === 0
  const sidePanel = con ? (
    <ConstellationDetail key={con.id} constellation={con} step={step} onClose={() => setConId(null)} />
  ) : selectedStar && mode === 'edit' ? (
    <StarPanel star={selectedStar} constellations={constellations} onClose={() => setSelectedStarId(null)} onBrightness={onBrightness} onDelete={onDelete} />
  ) : selectedStar && mode === 'view' ? (
    <div className="sky-panel">
      <div className="sky-panel-head">
        <h3>{selectedStar.name || 'Unbenannter Stern'}</h3>
      </div>
      <p className="hint">
        Helligkeit {selectedStar.brightness.toFixed(2)} · x {selectedStar.x.toFixed(1)} · y {selectedStar.y.toFixed(1)}
      </p>
      {(selectedStar.character_ids || []).length > 0 && (
        <p>{selectedStar.character_ids.map((id) => characters.find((c) => c.id === id)?.name).filter(Boolean).join(', ')}</p>
      )}
      {selectedStar.notes && <p className="hint">{selectedStar.notes}</p>}
      <button type="button" className="toggle sm" onClick={() => setMode('edit')}>
        Bearbeiten
      </button>
    </div>
  ) : panel === 'named' ? (
    <NamedStars stars={skyStars} onFind={(s) => (find(s), setSelectedStarId(s.id))} onClose={() => setPanel(null)} />
  ) : null

  return (
    <div className={`sky-view ${day ? 'day' : ''} ${sidePanel ? 'has-panel' : ''}`}>
      <div className="sky-toolbar">
        <h2>
          <Sparkles size={17} /> Sternbilder
        </h2>
        <div className="seg" role="tablist" aria-label="Modus">
          <button type="button" className={`seg-btn ${mode === 'view' ? 'on' : ''}`} onClick={() => setMode('view')}>
            <Eye size={13} /> Ansehen
          </button>
          <button type="button" className={`seg-btn ${mode === 'edit' ? 'on' : ''}`} onClick={() => (setMode('edit'), setConId(null))}>
            <Pencil size={13} /> Bearbeiten
          </button>
        </div>
        <div className="seg">
          <button type="button" className={`seg-btn ${!day ? 'on' : ''}`} onClick={() => setDay(false)}>
            <Moon size={13} /> Nacht
          </button>
          <button type="button" className={`seg-btn ${day ? 'on' : ''}`} onClick={() => setDay(true)}>
            <Sun size={13} /> Tag
          </button>
        </div>
        <div className="sky-toggles">
          {[
            ['labels', 'Beschriftung'],
            ['anchors', 'Anker'],
            ['pairs', 'Paare'],
            ['names', 'Sternnamen'],
          ].map(([k, label]) => (
            <label key={k} className="checkbox sm">
              <input type="checkbox" checked={!!show[k]} onChange={(e) => setShow(k, e.target.checked)} /> {label}
            </label>
          ))}
        </div>
        <select value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Familiensterne" className="sky-family">
          <option value="">Familiensterne: alle</option>
          {constellations.map((c) => (
            <option key={c.id} value={c.id}>
              {constellationLabel(c)}
            </option>
          ))}
        </select>
        <button type="button" className={`toggle sm with-label ${panel === 'named' ? 'on' : ''}`} onClick={() => (setPanel(panel === 'named' ? null : 'named'), setConId(null), setSelectedStarId(null))}>
          <Star size={13} /> Benannte Sterne
        </button>
        {mode === 'edit' && (
          <button type="button" className="toggle sm with-label sky-undo" disabled={!undo.length} onClick={doUndo} title={undo.length ? `Rückgängig: ${undo[undo.length - 1].label}` : 'Nichts rückgängig zu machen'}>
            <Undo2 size={13} /> Rückgängig
          </button>
        )}
        {source && (
          <button type="button" className="icon-btn sky-import" title="Aus Quelle importieren" aria-label="Aus Quelle importieren" onClick={() => setImporting(true)}>
            <FileJson size={16} />
          </button>
        )}
      </div>
      {(familyCon || mode === 'edit') && (
        <div className="sky-subbar">
          {familyCon && (
            <span className="sky-family-info">
              Familiensterne in <b style={{ color: familyCon.colour }}>{constellationLabel(familyCon)}</b>:{' '}
              {familyMembers.length ? familyMembers.map((m) => m.name).join(', ') : 'noch keine Figur'}
            </span>
          )}
          {mode === 'edit' && <span className="hint">Bearbeiten: in den leeren Himmel klicken legt einen Stern an · Stern anklicken / ziehen · Sternbilder nur in ihrer Detailansicht.</span>}
        </div>
      )}

      {empty ? (
        <div className="sky-empty">
          <p>Für dieses Projekt gibt es noch keinen Himmel.</p>
          {source && (
            <button type="button" className="toggle primary with-label" onClick={() => setImporting(true)}>
              <FileJson size={14} /> Nachthimmel importieren …
            </button>
          )}
        </div>
      ) : (
        <div className="sky-body">
          <div className="sky-stage">
            <SkyCanvas
              ref={canvas}
              chart={skyChart}
              constellations={constellations}
              stars={skyStars}
              mode={mode}
              day={day}
              show={show}
              selectedStarId={selectedStarId}
              highlightStarId={highlightStarId}
              focusConstellationId={family || conId}
              dimOthers={!!family}
              onSelectStar={(id) => (setSelectedStarId(id), setConId(null), setPanel(null))}
              onCreateStar={onCreateStar}
              onMoveStar={onMoveStar}
              onSelectConstellation={(id) => (setConId(id), setSelectedStarId(null), setPanel(null))}
              onBackground={() => (setSelectedStarId(null), setConId(null))}
            />
            <div className="sky-zoom">
              <button type="button" className="icon-btn" onClick={() => canvas.current?.zoomBy(1.5)} aria-label="Hineinzoomen">
                <ZoomIn size={16} />
              </button>
              <button type="button" className="icon-btn" onClick={() => canvas.current?.zoomBy(1 / 1.5)} aria-label="Herauszoomen">
                <ZoomOut size={16} />
              </button>
              <button type="button" className="icon-btn" onClick={() => canvas.current?.fit()} aria-label="Ganzer Himmel">
                <Maximize size={16} />
              </button>
            </div>
            <div className="sky-status">
              {constellations.length} Sternbilder {allValid ? '✓' : ''} · {skyStars.length} Sterne · {skyStars.filter((s) => s.name).length} benannt
            </div>
          </div>
          {sidePanel && <aside className="sky-side">{sidePanel}</aside>}
        </div>
      )}
      {importing && source && <SeedBundleDialog source={source} onClose={() => setImporting(false)} />}
    </div>
  )
}
