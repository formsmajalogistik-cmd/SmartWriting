// THE brightness scale of the night sky — the one shared mapping used by the
// renderer, the seed import and the editor. Measured from the PDF chart, in
// sky units (diameter = core diameter). Lesser stars must never look like an
// anchor or a constellation (code) star:
//
//   code star (fixed)   core 2.43, opacity 1.00, warm white #fff7e6, strong glow
//   anchor   (fixed)    core 1.21, opacity 0.75, cool blue  #b8c4eb, no glow
//   lesser, dim tier    brightness 0.00–0.45 → core 0.32–1.02, opacity 0.25–0.80,
//                       pale blue #c9d4ef, no glow   (all 950 seed soul stars)
//   FORBIDDEN BAND      0.45–0.55 (the anchor level) — never produced
//   lesser, bright tier brightness 0.55–0.90 → core 1.45–2.10, opacity 0.85–1.00,
//                       warm gold #ffe8c2, a soft glow growing with brightness
//                       that always stays smaller than a code star's glow
//   nothing above 0.90  (that would approach a constellation star)

export const DIM_MAX = 0.45
export const BRIGHT_MIN = 0.55
export const BRIGHT_MAX = 0.9
export const DEFAULT_DIM = 0.25 // a new star in the editor

export const CODE_STAR = Object.freeze({
  kind: 'code',
  diameter: 2.43,
  opacity: 1,
  colour: '#fff7e6',
  glowRadius: 2.43 * 1.9, // strong
  glowOpacity: 0.55,
})
export const ANCHOR_STAR = Object.freeze({
  kind: 'anchor',
  diameter: 1.21,
  opacity: 0.75,
  colour: '#b8c4eb',
  glowRadius: 0,
  glowOpacity: 0,
})

const DIM = { d0: 0.32, d1: 1.02, o0: 0.25, o1: 0.8, colour: '#c9d4ef' }
const BRIGHT = { d0: 1.45, d1: 2.1, o0: 0.85, o1: 1.0, colour: '#ffe8c2' }
const lerp = (a, b, t) => a + (b - a) * t
const clamp01 = (t) => Math.min(1, Math.max(0, t))
const round3 = (n) => Math.round(n * 1000) / 1000

// Any number → a legal brightness: within 0–0.90, never inside the anchor band
// (snaps to the nearer edge; `prefer` = 'up' | 'down' breaks a tie / follows a
// drag direction).
export function legalBrightness(b, prefer = null) {
  let v = Number.isFinite(+b) ? +b : 0
  v = Math.min(BRIGHT_MAX, Math.max(0, v))
  if (v > DIM_MAX && v < BRIGHT_MIN) {
    if (prefer === 'up') v = BRIGHT_MIN
    else if (prefer === 'down') v = DIM_MAX
    else v = v - DIM_MAX < BRIGHT_MIN - v ? DIM_MAX : BRIGHT_MIN
  }
  return round3(v)
}

export const tierOf = (b) => (legalBrightness(b) >= BRIGHT_MIN ? 'bright' : 'dim')

// How a LESSER star of brightness b looks.
// → { kind, tier, diameter, opacity, colour, glowRadius, glowOpacity }
export function starLook(brightness) {
  const b = legalBrightness(brightness)
  if (b <= DIM_MAX) {
    const t = b / DIM_MAX
    return {
      kind: 'lesser',
      tier: 'dim',
      brightness: b,
      diameter: round3(lerp(DIM.d0, DIM.d1, t)),
      opacity: round3(lerp(DIM.o0, DIM.o1, t)),
      colour: DIM.colour,
      glowRadius: 0,
      glowOpacity: 0,
    }
  }
  const t = (b - BRIGHT_MIN) / (BRIGHT_MAX - BRIGHT_MIN)
  const diameter = lerp(BRIGHT.d0, BRIGHT.d1, t)
  return {
    kind: 'lesser',
    tier: 'bright',
    brightness: b,
    diameter: round3(diameter),
    opacity: round3(lerp(BRIGHT.o0, BRIGHT.o1, t)),
    colour: BRIGHT.colour,
    // soft glow: 1.2× → 1.8× the core radius — max 1.89, below a code star's 4.6
    glowRadius: round3((diameter / 2) * lerp(1.2, 1.8, t)),
    glowOpacity: round3(lerp(0.18, 0.32, t)),
  }
}

// Seed star (diameter, opacity) → brightness. Dim-tier sizes map back onto the
// dim tier (diameter and opacity agree in the seed; both are averaged); bigger
// cores map onto the bright tier. Opacity alone is used when no diameter is given.
export function brightnessFromSeed(diameter, opacity = null) {
  const hasD = Number.isFinite(+diameter) && diameter != null
  const hasO = Number.isFinite(+opacity) && opacity != null
  if (hasD && +diameter >= BRIGHT.d0) {
    return legalBrightness(BRIGHT_MIN + clamp01((+diameter - BRIGHT.d0) / (BRIGHT.d1 - BRIGHT.d0)) * (BRIGHT_MAX - BRIGHT_MIN))
  }
  const fromD = hasD ? clamp01((+diameter - DIM.d0) / (DIM.d1 - DIM.d0)) * DIM_MAX : null
  const fromO = hasO ? clamp01((+opacity - DIM.o0) / (DIM.o1 - DIM.o0)) * DIM_MAX : null
  const parts = [fromD, fromO].filter((x) => x != null)
  if (!parts.length) return 0
  return legalBrightness(Math.min(DIM_MAX, parts.reduce((a, b) => a + b, 0) / parts.length))
}

// The editor slider runs over a CONTINUOUS position 0–0.80 that skips the band:
// positions ≤ 0.45 are brightness as is; above, brightness = position + 0.10.
export const SLIDER_MAX = BRIGHT_MAX - (BRIGHT_MIN - DIM_MAX)
export function sliderToBrightness(pos) {
  const p = Math.min(SLIDER_MAX, Math.max(0, +pos || 0))
  return legalBrightness(p <= DIM_MAX ? p : p + (BRIGHT_MIN - DIM_MAX))
}
export function brightnessToSlider(b) {
  const v = legalBrightness(b)
  return round3(v <= DIM_MAX ? v : v - (BRIGHT_MIN - DIM_MAX))
}

// By day only lesser stars at least this bright stay (faintly) visible.
export const DAY_MIN_BRIGHTNESS = 0.4
