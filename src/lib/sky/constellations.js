// Constellation geometry + the height code (pure).
// Sky units, origin top-left, y DOWNWARD. A code star sits at
//   (anchor.x + cumulative gaps, anchor.y − height).
// Code: height / step = alphabet position (A = 1 … Z = 26); gaps carry no meaning.
import { BRIGHT_MIN, legalBrightness } from './brightness.js'

export const DEFAULT_STEP = 2
export const MIN_DISTANCE_TO_CODE_STAR = 3

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const letterFor = (height, step = DEFAULT_STEP) => {
  const n = Math.round(height / step)
  return Number.isInteger(height / step) && n >= 1 && n <= 26 ? LETTERS[n - 1] : '?'
}

// [{ x, y, gap, height, letter, index }]
export function codeStarPositions(c) {
  const a = c?.sky_anchor || { x: 0, y: 0 }
  let x = +a.x || 0
  return (Array.isArray(c?.stars) ? c.stars : []).map((s, index) => {
    x += +s.gap || 0
    return { x, y: (+a.y || 0) - (+s.height || 0), gap: +s.gap || 0, height: +s.height || 0, letter: s.letter, index }
  })
}

export function decodeName(c, step = DEFAULT_STEP) {
  return (c?.stars || []).map((s) => letterFor(+s.height || 0, step)).join('')
}

// ✓ when the heights spell the god's name (and the stored letters agree).
export function validate(c, step = DEFAULT_STEP) {
  const decoded = decodeName(c, step)
  const target = String(c?.god_name ?? '').toUpperCase()
  const lettersOk = (c?.stars || []).every((s, i) => !s.letter || s.letter.toUpperCase() === decoded[i])
  return { decoded, target, ok: decoded === target && lettersOk, lettersOk }
}

// "Höhen aus Namen berechnen": keep the gaps (new letters reuse the last gap).
export function starsFromName(name, stars = [], step = DEFAULT_STEP) {
  const letters = String(name || '').toUpperCase().replace(/[^A-Z]/g, '')
  const fallbackGap = stars.length ? +stars[stars.length - 1].gap || 7 : 7
  return [...letters].map((L, i) => ({
    gap: stars[i] ? +stars[i].gap || fallbackGap : fallbackGap,
    height: (LETTERS.indexOf(L) + 1) * step,
    letter: L,
  }))
}

// The area between the anchor and the highest star (where a bright star could
// be misread as a letter). { x0, x1, y0, y1 } with y0 < y1.
export function bounds(c) {
  const a = c?.sky_anchor || { x: 0, y: 0 }
  const pts = codeStarPositions(c)
  const xs = [+a.x, ...pts.map((p) => p.x)]
  const ys = [+a.y, ...pts.map((p) => p.y)]
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

// Non-blocking warnings for a lesser star:
//   near   — within 3 units of a code star
//   inside — bright tier (> 0.55) inside a constellation's bounding area
export function starWarnings(star, constellations = []) {
  const out = []
  const b = legalBrightness(star.brightness)
  for (const c of constellations) {
    for (const p of codeStarPositions(c)) {
      const d = dist(star, p)
      if (d < MIN_DISTANCE_TO_CODE_STAR) {
        out.push({ type: 'near', constellation: c.god_name, letter: p.letter, distance: Math.round(d * 100) / 100 })
        break
      }
    }
    if (b >= BRIGHT_MIN) {
      const bb = bounds(c)
      if (star.x >= bb.x0 && star.x <= bb.x1 && star.y >= bb.y0 && star.y <= bb.y1) {
        out.push({ type: 'inside', constellation: c.god_name })
      }
    }
  }
  return out
}

export function warningText(w) {
  if (w.type === 'near') return `Liegt nur ${w.distance} Einheiten neben dem Codestern ${w.letter} von ${w.constellation} (Abstand ≥ 3 empfohlen).`
  return `Heller Stern im Bereich von ${w.constellation} — könnte als Buchstabe gelesen werden.`
}

// Nearest code star distance (for checks over the whole sky).
export function minDistanceToCodeStars(star, constellations = []) {
  let best = Infinity
  for (const c of constellations) for (const p of codeStarPositions(c)) best = Math.min(best, dist(star, p))
  return best
}

// Pairs drawn side by side: [[left, right]] by pair_partner, left = smaller x.
export function constellationPairs(constellations = []) {
  const seen = new Set()
  const pairs = []
  for (const c of constellations) {
    if (seen.has(c.god_name)) continue
    const p = constellations.find((o) => o.god_name === c.pair_partner && o.pair_partner === c.god_name)
    if (!p) continue
    seen.add(c.god_name)
    seen.add(p.god_name)
    pairs.push((+c.sky_anchor?.x || 0) <= (+p.sky_anchor?.x || 0) ? [c, p] : [p, c])
  }
  return pairs
}
