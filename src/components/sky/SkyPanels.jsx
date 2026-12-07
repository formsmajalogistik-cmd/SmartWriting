import { useEffect, useMemo, useState } from 'react'
import { Trash2, AlertTriangle, X, Search, Crosshair, User, Check, Wand2 } from 'lucide-react'
import { useStore } from '../../state/store.jsx'
import AddCombo from '../AddCombo.jsx'
import {
  starLook, legalBrightness, sliderToBrightness, brightnessToSlider, SLIDER_MAX, DIM_MAX, BRIGHT_MIN, BRIGHT_MAX,
} from '../../lib/sky/brightness.js'
import { codeStarPositions, validate, starsFromName, starWarnings, warningText, letterFor, DEFAULT_STEP } from '../../lib/sky/constellations.js'
import { titleCharacterOptions } from './skyUtil.js'

// ---- the lesser-star editor ---------------------------------------------------------

export function StarPanel({ star, constellations, onClose, onBrightness, onDelete }) {
  const { characters, updateSkyStar, openCard } = useStore()
  const [name, setName] = useState(star.name || '')
  const [notes, setNotes] = useState(star.notes || '')
  const [pos, setPos] = useState(brightnessToSlider(star.brightness))
  useEffect(() => {
    setName(star.name || '')
    setNotes(star.notes || '')
    setPos(brightnessToSlider(star.brightness))
  }, [star.id, star.name, star.notes, star.brightness])
  const b = sliderToBrightness(pos)
  const look = starLook(b)
  const warnings = useMemo(() => starWarnings({ ...star, brightness: b }, constellations), [star, b, constellations])
  const linked = (star.character_ids || []).map((id) => characters.find((c) => c.id === id)).filter(Boolean)
  const options = useMemo(() => titleCharacterOptions(characters.filter((c) => !(star.character_ids || []).includes(c.id))), [characters, star.character_ids])
  const commitBrightness = () => {
    if (b !== legalBrightness(star.brightness)) onBrightness(star, b)
  }
  return (
    <div className="sky-panel star-panel" data-star={star.id}>
      <div className="sky-panel-head">
        <h3>{star.name || 'Unbenannter Stern'}</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
          <X size={16} />
        </button>
      </div>
      <p className="hint">
        x {star.x.toFixed(2)} · y {star.y.toFixed(2)} · {star.origin === 'seed' ? 'aus der Himmelskarte' : 'in der App angelegt'}
      </p>
      <label className="field">
        <span>Name</span>
        <input
          value={name}
          placeholder="z. B. Edda"
          aria-label="Name des Sterns"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name !== (star.name || '') && updateSkyStar(star.id, { name: name.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </label>
      <div className="field">
        <span>Verbundene Figuren</span>
        <ul className="chip-list">
          {linked.map((c) => (
            <li key={c.id} className="chip">
              <button type="button" className="chip-link chip-label" onClick={() => openCard('character', c.id)} title="Karte öffnen">
                <User size={11} /> {c.name}
              </button>
              <button
                type="button"
                className="chip-remove"
                aria-label={`${c.name} lösen`}
                onClick={() => updateSkyStar(star.id, { character_ids: star.character_ids.filter((x) => x !== c.id) })}
              >
                <X size={11} />
              </button>
            </li>
          ))}
        </ul>
        <AddCombo
          placeholder="Figur suchen …"
          options={options}
          onPick={(id) => updateSkyStar(star.id, { character_ids: [...(star.character_ids || []), id] })}
        />
      </div>
      <div className="field">
        <span>
          Helligkeit <b className="sky-bvalue">{b.toFixed(2)}</b> · {look.tier === 'dim' ? 'schwach' : 'hell'}
        </span>
        <input
          type="range"
          min={0}
          max={SLIDER_MAX}
          step={0.005}
          value={pos}
          aria-label="Helligkeit"
          onChange={(e) => setPos(+e.target.value)}
          onPointerUp={commitBrightness}
          onKeyUp={commitBrightness}
          onBlur={commitBrightness}
        />
        <div className="sky-scale" aria-hidden="true">
          <span style={{ flex: DIM_MAX }}>schwach 0–{DIM_MAX}</span>
          <span className="sky-scale-gap">│ Ankerband {DIM_MAX}–{BRIGHT_MIN} übersprungen │</span>
          <span style={{ flex: BRIGHT_MAX - BRIGHT_MIN }}>
            hell {BRIGHT_MIN}–{BRIGHT_MAX}
          </span>
        </div>
        <svg className="sky-preview" viewBox="-4 -4 8 8" aria-hidden="true">
          <rect x={-4} y={-4} width={8} height={8} fill="#070b18" />
          {look.glowRadius > 0 && <circle r={look.glowRadius} fill="url(#pv-glow)" opacity={look.glowOpacity * 2.2} />}
          <defs>
            <radialGradient id="pv-glow">
              <stop offset="0%" stopColor="#ffe8c2" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#ffe8c2" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle r={look.diameter / 2} fill={look.colour} opacity={look.opacity} />
        </svg>
      </div>
      {warnings.length > 0 && (
        <ul className="sky-warnings" role="alert">
          {warnings.map((w, i) => (
            <li key={i}>
              <AlertTriangle size={13} /> {warningText(w)}
            </li>
          ))}
        </ul>
      )}
      <label className="field">
        <span>Notizen</span>
        <textarea rows={3} value={notes} aria-label="Notizen zum Stern" onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (star.notes || '') && updateSkyStar(star.id, { notes })} />
      </label>
      <button
        type="button"
        className="toggle danger-text with-label"
        onClick={() => window.confirm(`${star.name ? `Stern „${star.name}“` : 'Diesen Stern'} löschen?`) && onDelete(star)}
      >
        <Trash2 size={13} /> Stern löschen
      </button>
    </div>
  )
}

// ---- constellation detail ---------------------------------------------------------------

export function ConstellationDetail({ constellation: c, step = DEFAULT_STEP, onClose }) {
  const { characters, updateConstellation, openCard } = useStore()
  const v = validate(c, step)
  const pts = codeStarPositions({ ...c, sky_anchor: { x: 0, y: 0 } })
  const card = c.character_id ? characters.find((x) => x.id === c.character_id) : characters.find((x) => x.name === c.god_name)
  const family = characters.filter((x) => x.card?.family_constellation_id === c.id)
  const setStars = (stars) => updateConstellation(c.id, { stars })
  const W = Math.max(30, (pts.length ? pts[pts.length - 1].x : 0) + 10)
  const H = 26 * step
  const Y = (h) => H - h + 4
  return (
    <div className="sky-panel con-panel" data-god={c.god_name}>
      <div className="sky-panel-head">
        <h3 style={{ color: c.colour }}>
          {c.god_name} · {c.element_de}
        </h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
          <X size={16} />
        </button>
      </div>
      <p className={`con-decoded ${v.ok ? 'ok' : 'bad'}`}>
        Höhen ergeben <b>{v.decoded || '—'}</b> {v.ok ? <Check size={15} aria-label="stimmt" /> : <span>✗ (erwartet {v.target})</span>}
      </p>
      <svg className="con-grid" viewBox={`-10 0 ${W + 12} ${H + 10}`} role="img" aria-label="Messgitter">
        {Array.from({ length: 27 }, (_, i) => i).map((i) => (
          <g key={i}>
            <line x1={0} x2={W} y1={Y(i * step)} y2={Y(i * step)} stroke={i === 0 ? c.colour : 'rgba(200,210,240,0.16)'} strokeWidth={i === 0 ? 0.35 : 0.12} />
            <text x={-1.5} y={Y(i * step) + 0.6} fontSize={1.6} textAnchor="end" fill={i === 0 ? c.colour : 'rgba(200,210,240,0.55)'}>
              {i === 0 ? 'Anker' : letterFor(i * step, step)}
            </text>
          </g>
        ))}
        <circle cx={0} cy={Y(0)} r={0.6} fill="#b8c4eb" />
        {pts.map((p) => (
          <g key={p.index} className="con-grid-star">
            <line x1={p.x} x2={p.x} y1={Y(0)} y2={Y(p.height)} stroke={c.colour} strokeWidth={0.15} strokeDasharray="0.6 0.5" />
            <circle cx={p.x} cy={Y(p.height)} r={1.2} fill="#fff7e6" />
            <text x={p.x} y={Y(p.height) - 2} fontSize={2} textAnchor="middle" fill="#fff7e6">
              {letterFor(p.height, step)}
            </text>
            <text x={p.x} y={Y(0) + 3.2} fontSize={1.5} textAnchor="middle" fill="rgba(200,210,240,0.75)">
              {p.height}
            </text>
          </g>
        ))}
      </svg>
      <table className="con-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Abstand</th>
            <th>Höhe</th>
            <th>Buchstabe</th>
          </tr>
        </thead>
        <tbody>
          {c.stars.map((s, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={s.gap}
                  aria-label={`Abstand ${i + 1}`}
                  onChange={(e) => setStars(c.stars.map((x, j) => (j === i ? { ...x, gap: +e.target.value || 0 } : x)))}
                />
              </td>
              <td>{s.height}</td>
              <td>
                {letterFor(s.height, step)}
                {s.letter && s.letter !== letterFor(s.height, step) ? ` (gespeichert: ${s.letter})` : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="con-actions">
        <button type="button" className="toggle sm with-label" onClick={() => setStars(starsFromName(c.god_name, c.stars, step))}>
          <Wand2 size={13} /> Höhen aus Namen berechnen
        </button>
      </div>
      <div className="con-anchor">
        <span className="hint">Ankerstern (nur hier verschiebbar):</span>
        <label>
          x{' '}
          <input type="number" step={0.01} value={c.sky_anchor.x} aria-label="Anker x" onChange={(e) => updateConstellation(c.id, { sky_anchor: { ...c.sky_anchor, x: +e.target.value } })} />
        </label>
        <label>
          y{' '}
          <input type="number" step={0.01} value={c.sky_anchor.y} aria-label="Anker y" onChange={(e) => updateConstellation(c.id, { sky_anchor: { ...c.sky_anchor, y: +e.target.value } })} />
        </label>
      </div>
      <p className="con-meta">
        Wurzel {c.root || '—'} · Paar mit {c.pair_partner || '—'}
      </p>
      <p>
        {card ? (
          <button type="button" className="toggle sm with-label con-card-link" onClick={() => openCard('character', card.id)}>
            <User size={13} /> Karte von {card.name} öffnen
          </button>
        ) : (
          <span className="hint">Keine Karte „{c.god_name}“ im Projekt.</span>
        )}
      </p>
      {family.length > 0 && (
        <p className="con-family">
          Familiensterne von: {family.map((f) => f.name).join(', ')}
        </p>
      )}
    </div>
  )
}

// ---- named stars ------------------------------------------------------------------------

export function NamedStars({ stars, onFind, onClose }) {
  const { characters } = useStore()
  const [q, setQ] = useState('')
  const named = useMemo(() => {
    const qq = q.trim().toLowerCase()
    return stars
      .filter((s) => s.name)
      .map((s) => ({ s, who: (s.character_ids || []).map((id) => characters.find((c) => c.id === id)?.name).filter(Boolean) }))
      .filter(({ s, who }) => !qq || s.name.toLowerCase().includes(qq) || who.some((n) => n.toLowerCase().includes(qq)))
      .sort((a, b) => a.s.name.localeCompare(b.s.name, 'de'))
  }, [stars, characters, q])
  return (
    <div className="sky-panel named-panel">
      <div className="sky-panel-head">
        <h3>Benannte Sterne ({stars.filter((s) => s.name).length})</h3>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Schließen">
          <X size={16} />
        </button>
      </div>
      <div className="search-box sky-find">
        <Search size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Stern oder Figur …" aria-label="Benannte Sterne durchsuchen" />
      </div>
      <ul className="named-list">
        {named.map(({ s, who }) => (
          <li key={s.id}>
            <button type="button" className="named-star" data-name={s.name} onClick={() => onFind(s)}>
              <Crosshair size={13} /> <b>{s.name}</b>
              {who.length > 0 && <span className="hint"> · {who.join(', ')}</span>}
            </button>
          </li>
        ))}
        {named.length === 0 && <li className="hint">Keine benannten Sterne{q ? ' für diese Suche' : ''}.</li>}
      </ul>
    </div>
  )
}
