import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { starLook, CODE_STAR, ANCHOR_STAR, DAY_MIN_BRIGHTNESS } from '../../lib/sky/brightness.js'
import { codeStarPositions, constellationPairs, bounds } from '../../lib/sky/constellations.js'

// The whole night sky as SVG, drawn from the data (sky units, origin top-left,
// y downward). Pan with a drag, zoom with the wheel or a pinch. Every star's
// look comes from the ONE shared brightness scale.
//   mode 'view' — clicks select constellations / named stars; never edits
//   mode 'edit' — click empty sky → new star; click a lesser star → select;
//                 drag a lesser star → move. Code stars + anchors stay fixed.

const MARGIN = 14
const HIT_PX = 7 // pick radius on screen

function useViewBox(width, height) {
  const full = useMemo(() => ({ x: -MARGIN, y: -MARGIN, w: width + 2 * MARGIN, h: height + 2 * MARGIN }), [width, height])
  const [vb, setVb] = useState(full)
  return [vb, setVb, full]
}

const SkyCanvas = forwardRef(function SkyCanvas(
  {
    chart,
    constellations,
    stars,
    mode,
    day,
    show,
    selectedStarId,
    highlightStarId,
    focusConstellationId,
    dimOthers,
    onSelectStar,
    onCreateStar,
    onMoveStar,
    onSelectConstellation,
    onBackground,
  },
  ref,
) {
  const width = chart?.width || 538.29
  const height = chart?.height || 380.61
  const [vb, setVb, full] = useViewBox(width, height)
  const svgRef = useRef(null)
  const pointers = useRef(new Map())
  const gesture = useRef(null)
  const [dragPos, setDragPos] = useState(null) // { id, x, y } while dragging a star

  const codePts = useMemo(
    () => constellations.map((c) => ({ c, pts: codeStarPositions(c) })),
    [constellations],
  )

  const toSky = useCallback((clientX, clientY) => {
    const svg = svgRef.current
    const pt = svg.createSVGPoint()
    pt.x = clientX
    pt.y = clientY
    const p = pt.matrixTransform(svg.getScreenCTM().inverse())
    return { x: p.x, y: p.y }
  }, [])
  const unitsPerPx = useCallback(() => {
    const r = svgRef.current?.getBoundingClientRect()
    if (!r?.width) return 1
    return Math.max(vb.w / r.width, vb.h / r.height)
  }, [vb])

  useImperativeHandle(
    ref,
    () => ({
      // Centre on a point at a comfortable zoom.
      centreOn(x, y, zoom = 6) {
        const w = full.w / zoom
        const h = full.h / zoom
        setVb({ x: x - w / 2, y: y - h / 2, w, h })
      },
      fit() {
        setVb(full)
      },
      zoomBy(f) {
        setVb((v) => {
          const cx = v.x + v.w / 2
          const cy = v.y + v.h / 2
          const w = Math.min(full.w * 1.5, Math.max(full.w / 60, v.w / f))
          const h = (w / v.w) * v.h
          return { x: cx - w / 2, y: cy - h / 2, w, h }
        })
      },
    }),
    [full, setVb],
  )

  const zoomAt = (sx, sy, factor) => {
    setVb((v) => {
      const w = Math.min(full.w * 1.5, Math.max(full.w / 60, v.w / factor))
      const h = (w / v.w) * v.h
      const fx = (sx - v.x) / v.w
      const fy = (sy - v.y) / v.h
      return { x: sx - fx * w, y: sy - fy * h, w, h }
    })
  }
  // Native, non-passive wheel listener so zooming never scrolls the page.
  const wheelRef = useRef(null)
  wheelRef.current = (e) => {
    e.preventDefault()
    const p = toSky(e.clientX, e.clientY)
    zoomAt(p.x, p.y, e.deltaY < 0 ? 1.18 : 1 / 1.18)
  }
  useEffect(() => {
    const el = svgRef.current
    if (!el) return undefined
    const h = (e) => wheelRef.current(e)
    el.addEventListener('wheel', h, { passive: false })
    return () => el.removeEventListener('wheel', h)
  }, [])

  // What is under the pointer? A lesser star, a code star/anchor (→ its
  // constellation), a star name … or empty sky.
  const pick = (p) => {
    // Labels are drawn on top, so a click on one wins over a faint star.
    if (show.labels) {
      for (const { c } of codePts) {
        const lx = c.sky_anchor.x
        const ly = c.sky_anchor.y + 7
        const w = (c.god_name.length + c.element_de.length + 3) * 2.3
        if (p.x >= lx - 1 && p.x <= lx + w && p.y >= ly - 4.5 && p.y <= ly + 1.5) return { type: 'constellation', id: c.id }
      }
    }
    const r = HIT_PX * unitsPerPx()
    let best = null
    let bestD = Infinity
    for (const s of stars) {
      const d = Math.hypot(s.x - p.x, s.y - p.y)
      if (d < Math.max(r, starLook(s.brightness).diameter / 2) && d < bestD) {
        best = { type: 'star', id: s.id }
        bestD = d
      }
    }
    for (const { c, pts } of codePts) {
      for (const q of [{ x: c.sky_anchor.x, y: c.sky_anchor.y }, ...pts]) {
        const d = Math.hypot(q.x - p.x, q.y - p.y)
        if (d < Math.max(r, CODE_STAR.diameter / 2) && d < bestD - 0.01) {
          best = { type: 'constellation', id: c.id }
          bestD = d
        }
      }
    }
    return best
  }

  const onPointerDown = (e) => {
    svgRef.current.setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      gesture.current = { type: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), vb }
      setDragPos(null)
      return
    }
    const p = toSky(e.clientX, e.clientY)
    const hit = pick(p)
    if (mode === 'edit' && hit?.type === 'star') {
      const s = stars.find((x) => x.id === hit.id)
      onSelectStar(hit.id)
      gesture.current = { type: 'star', id: hit.id, start: p, from: { x: s.x, y: s.y }, moved: false }
      return
    }
    gesture.current = { type: 'pan', start: { x: e.clientX, y: e.clientY }, vb, moved: false, hit, at: p }
  }
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = gesture.current
    if (!g) return
    if (g.type === 'pinch' && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = toSky((a.x + b.x) / 2, (a.y + b.y) / 2)
      const f = dist / g.dist
      const w = Math.min(full.w * 1.5, Math.max(full.w / 60, g.vb.w / f))
      const h = (w / g.vb.w) * g.vb.h
      const fx = (mid.x - vb.x) / vb.w
      const fy = (mid.y - vb.y) / vb.h
      setVb({ x: mid.x - fx * w, y: mid.y - fy * h, w, h })
      return
    }
    if (g.type === 'star') {
      const p = toSky(e.clientX, e.clientY)
      const dx = p.x - g.start.x
      const dy = p.y - g.start.y
      if (!g.moved && Math.hypot(dx, dy) < 4 * unitsPerPx()) return
      g.moved = true
      setDragPos({ id: g.id, x: g.from.x + dx, y: g.from.y + dy })
      return
    }
    if (g.type === 'pan') {
      const dxPx = e.clientX - g.start.x
      const dyPx = e.clientY - g.start.y
      if (!g.moved && Math.hypot(dxPx, dyPx) < 4) return
      g.moved = true
      const r = svgRef.current.getBoundingClientRect()
      const k = Math.max(g.vb.w / r.width, g.vb.h / r.height)
      setVb({ ...g.vb, x: g.vb.x - dxPx * k, y: g.vb.y - dyPx * k })
    }
  }
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    if (pointers.current.size > 0) return
    gesture.current = null
    if (!g) return
    if (g.type === 'star') {
      if (g.moved && dragPos && dragPos.id === g.id) onMoveStar(g.id, { x: round2(dragPos.x), y: round2(dragPos.y) }, g.from)
      setDragPos(null)
      return
    }
    if (g.type === 'pan' && !g.moved) {
      if (g.hit?.type === 'constellation') return onSelectConstellation(g.hit.id)
      if (g.hit?.type === 'star') {
        const s = stars.find((x) => x.id === g.hit.id)
        if (mode === 'view' && s) return onSelectStar(s.id)
      }
      if (mode === 'edit' && !g.hit) return onCreateStar(round2(g.at.x), round2(g.at.y))
      onBackground?.()
    }
  }

  const pairs = useMemo(() => constellationPairs(constellations), [constellations])
  const isDim = (c) => dimOthers && focusConstellationId && c.id !== focusConstellationId

  return (
    <svg
      ref={svgRef}
      className={`sky-svg ${day ? 'day' : 'night'} mode-${mode}`}
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      preserveAspectRatio="xMidYMid meet"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      role="img"
      aria-label="Nachthimmel"
      data-stars={stars.length}
    >
      <defs>
        <radialGradient id="glow-code">
          <stop offset="0%" stopColor="#fff7e6" stopOpacity="0.9" />
          <stop offset="45%" stopColor="#fff7e6" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#fff7e6" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="glow-bright">
          <stop offset="0%" stopColor="#ffe8c2" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#ffe8c2" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sky-night" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#060914" />
          <stop offset="100%" stopColor="#0d1530" />
        </linearGradient>
        <linearGradient id="sky-day" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#7fb2e5" />
          <stop offset="100%" stopColor="#b9d6f2" />
        </linearGradient>
      </defs>
      <rect x={-MARGIN * 4} y={-MARGIN * 4} width={width + MARGIN * 8} height={height + MARGIN * 8} fill={day ? 'url(#sky-day)' : 'url(#sky-night)'} />
      <rect x={0} y={0} width={width} height={height} fill="none" stroke={day ? 'rgba(20,40,80,0.18)' : 'rgba(255,255,255,0.06)'} strokeWidth={0.3} />

      {/* Lesser stars (soul stars + named stars) */}
      <g className="sky-lesser">
        {stars.map((s) => {
          const pos = dragPos?.id === s.id ? dragPos : s
          const look = starLook(s.brightness)
          if (day && look.brightness < DAY_MIN_BRIGHTNESS) return null
          const r = look.diameter / 2
          return (
            <g key={s.id} data-star={s.id} data-b={look.brightness}>
              {!day && look.glowRadius > 0 && <circle cx={pos.x} cy={pos.y} r={look.glowRadius} fill="url(#glow-bright)" opacity={look.glowOpacity * 2.2} />}
              <circle cx={pos.x} cy={pos.y} r={r} fill={day ? '#ffffff' : look.colour} opacity={day ? look.opacity * 0.35 : look.opacity} />
            </g>
          )
        })}
      </g>

      {/* Constellations: anchors + code stars */}
      {codePts.map(({ c, pts }) => {
        const a = c.sky_anchor
        const dim = isDim(c)
        const focus = c.id === focusConstellationId
        return (
          <g key={c.id} className="sky-constellation" data-god={c.god_name} opacity={dim ? 0.22 : 1}>
            {focus && (
              <rect
                x={bounds(c).x0 - 3}
                y={bounds(c).y0 - 3}
                width={bounds(c).x1 - bounds(c).x0 + 6}
                height={bounds(c).y1 - bounds(c).y0 + 6}
                rx={2}
                fill="none"
                stroke={c.colour}
                strokeWidth={0.35}
                strokeDasharray="1.2 0.8"
              />
            )}
            {show.anchors && <circle cx={a.x} cy={a.y} r={2.3} fill="none" stroke={day ? '#203060' : c.colour} strokeWidth={0.28} opacity={0.9} className="sky-anchor-ring" />}
            <circle cx={a.x} cy={a.y} r={ANCHOR_STAR.diameter / 2} fill={day ? '#34406a' : ANCHOR_STAR.colour} opacity={ANCHOR_STAR.opacity} className="sky-anchor" />
            {pts.map((p) => (
              <g key={p.index}>
                {!day && <circle cx={p.x} cy={p.y} r={CODE_STAR.glowRadius} fill="url(#glow-code)" opacity={CODE_STAR.glowOpacity} />}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={CODE_STAR.diameter / 2}
                  fill={day ? c.colour : CODE_STAR.colour}
                  stroke={day ? '#1b2440' : 'none'}
                  strokeWidth={day ? 0.25 : 0}
                  className="sky-code"
                />
              </g>
            ))}
            {show.labels && (
              <text x={a.x} y={a.y + 7} className="sky-label" fill={day ? darken(c.colour) : c.colour} fontSize={4}>
                {c.god_name} · {c.element_de}
              </text>
            )}
          </g>
        )
      })}

      {/* Pair brackets */}
      {show.pairs &&
        pairs.map(([l, r]) => {
          const lp = codeStarPositions(l)
          const rp = codeStarPositions(r)
          const x0 = l.sky_anchor.x
          const x1 = rp.length ? rp[rp.length - 1].x : r.sky_anchor.x
          const y = Math.max(l.sky_anchor.y, r.sky_anchor.y) + (show.labels ? 11 : 5)
          void lp
          return (
            <path
              key={`${l.id}-${r.id}`}
              d={`M${x0} ${y - 1.6} L${x0} ${y} L${x1} ${y} L${x1} ${y - 1.6}`}
              fill="none"
              stroke={day ? 'rgba(20,30,60,0.55)' : 'rgba(200,210,240,0.45)'}
              strokeWidth={0.3}
              className="sky-pair"
            />
          )
        })}

      {/* Names of named stars */}
      {show.names &&
        stars
          .filter((s) => s.name)
          .map((s) => {
            const pos = dragPos?.id === s.id ? dragPos : s
            return (
              <text key={`n-${s.id}`} x={pos.x + 2.2} y={pos.y + 1} className="sky-star-name" fill={day ? '#1b2440' : '#ffe8c2'} fontSize={2.8}>
                {s.name}
              </text>
            )
          })}

      {/* Selection + found-star highlight */}
      {[selectedStarId, highlightStarId].filter(Boolean).map((id, i) => {
        const s = stars.find((x) => x.id === id)
        if (!s) return null
        const pos = dragPos?.id === s.id ? dragPos : s
        return (
          <circle
            key={`${id}-${i}`}
            cx={pos.x}
            cy={pos.y}
            r={i === 0 && id === selectedStarId ? 2.2 : 3.2}
            fill="none"
            stroke={id === highlightStarId ? '#7dd3fc' : '#ffffff'}
            strokeWidth={0.35}
            className={id === highlightStarId ? 'sky-highlight' : 'sky-selected'}
          />
        )
      })}
    </svg>
  )
})

const round2 = (n) => Math.round(n * 100) / 100
function darken(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return '#1b2440'
  const n = parseInt(m[1], 16)
  const f = 0.55
  const r = Math.round(((n >> 16) & 255) * f)
  const g = Math.round(((n >> 8) & 255) * f)
  const b = Math.round((n & 255) * f)
  return `rgb(${r},${g},${b})`
}

export default SkyCanvas
