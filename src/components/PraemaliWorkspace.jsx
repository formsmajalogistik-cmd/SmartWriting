import { lazy, Suspense, useState } from 'react'
import { BookOpen, Languages, Loader2 } from 'lucide-react'
import WoerterbuchView from './woerterbuch/WoerterbuchView.jsx'

// The Praemali workspace (top bar → "Praemali"): Wörterbuch and Übersetzer.
// The Übersetzer is rebuilt on the project's Wörterbuch in a later session; the
// earlier tools (sentence builder, phrase library) stay reachable there so no
// saved phrase becomes invisible in the meantime.
const LegacyPraemali = lazy(() => import('./PraemaliView.jsx'))

const TABS = [
  ['woerterbuch', 'Wörterbuch', BookOpen],
  ['uebersetzer', 'Übersetzer', Languages],
]

export default function PraemaliWorkspace() {
  const [tab, setTab] = useState('woerterbuch')
  const [legacy, setLegacy] = useState(false)
  return (
    <div className="praemali-workspace">
      <div className="pw-head">
        <h2>Praemali</h2>
        <nav className="seg pw-tabs" aria-label="Praemali">
          {TABS.map(([k, label, Icon]) => (
            <button key={k} type="button" className={`seg-btn ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
              <Icon size={14} /> {label}
            </button>
          ))}
        </nav>
      </div>
      {tab === 'woerterbuch' && <WoerterbuchView />}
      {tab === 'uebersetzer' && (
        <div className="pw-later">
          {!legacy ? (
            <>
              <p className="pw-later-title">Kommt später.</p>
              <p className="hint">
                Der Übersetzer wird auf dem Wörterbuch dieses Projekts neu aufgebaut. Bis dahin sind die bisherigen
                Werkzeuge (Satzbau und Phrasensammlung) weiter erreichbar.
              </p>
              <button type="button" className="toggle" onClick={() => setLegacy(true)}>
                Bisherige Werkzeuge öffnen
              </button>
            </>
          ) : (
            <Suspense fallback={<div className="map-state"><Loader2 className="spin" size={22} /> wird geladen …</div>}>
              <LegacyPraemali />
            </Suspense>
          )}
        </div>
      )}
    </div>
  )
}
