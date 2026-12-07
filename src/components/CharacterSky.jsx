import { Crosshair, Sparkles } from 'lucide-react'
import { useStore } from '../state/store.jsx'

// On a character card: "Familiensterne" (the constellation where the
// character's family stars lie) and "Sterne am Himmel" (lesser stars linked to
// the character), each with a jump into the sky view.
export default function CharacterSky({ characterId, value, onChange }) {
  const { constellations, skyStars, openSkyStar, openSkyConstellation } = useStore()
  const mine = skyStars.filter((s) => (s.character_ids || []).includes(characterId))
  if (!constellations.length && !mine.length) return null
  const fam = constellations.find((c) => c.id === value) || null
  return (
    <section className="char-sky">
      <div className="char-sky-row">
        <label className="field">
          <span>
            <Sparkles size={12} /> Familiensterne
          </span>
          <select value={value || ''} onChange={(e) => onChange(e.target.value || null)} aria-label="Familiensterne">
            <option value="">— keine —</option>
            {constellations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.god_name} ({c.element_de})
              </option>
            ))}
          </select>
        </label>
        {fam && (
          <button type="button" className="toggle sm with-label" onClick={() => openSkyConstellation(fam.id)}>
            <Crosshair size={13} /> Am Himmel zeigen
          </button>
        )}
      </div>
      <div className="char-sky-stars">
        <h4>Sterne am Himmel ({mine.length})</h4>
        {mine.length === 0 ? (
          <p className="hint">Kein Stern mit dieser Figur verbunden — im Sternbilder-Editor einen Stern wählen und die Figur verknüpfen.</p>
        ) : (
          <ul>
            {mine.map((s) => (
              <li key={s.id}>
                <span>{s.name || `unbenannter Stern (${s.x.toFixed(0)}, ${s.y.toFixed(0)})`}</span>
                <button type="button" className="toggle sm with-label" onClick={() => openSkyStar(s.id)}>
                  <Crosshair size={13} /> Am Himmel zeigen
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
