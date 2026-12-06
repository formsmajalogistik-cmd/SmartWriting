// Import log + result counts (shared by the import dialog and the Export view).
const COUNT_LABELS = [
  ['neu', 'neu'],
  ['geaendert', 'aktualisiert'],
  ['unveraendert', 'unverändert'],
  ['konflikt', 'Konflikte'],
  ['konflikt_meine', 'davon meine behalten'],
  ['konflikt_neu', 'davon neue übernommen'],
  ['konflikt_uebersprungen', 'davon übersprungen'],
  ['nicht_mehr_in_quelle', 'nicht mehr in der Quelle'],
  ['geloescht', 'gelöscht'],
]
export function ImportCounts({ counts = {} }) {
  return (
    <ul className="si-result">
      {COUNT_LABELS.filter(([k]) => counts[k]).map(([k, label]) => (
        <li key={k}>
          <b>{counts[k]}</b> {label}
        </li>
      ))}
      {!COUNT_LABELS.some(([k]) => counts[k]) && <li>keine Änderungen</li>}
    </ul>
  )
}

// Merge imports log per section: { sections: { places: { neu, ergaenzt, … } } }.
const SECTION_LABELS = {
  regions: 'Regionen',
  places: 'Orte',
  gods: 'Gottheiten',
  relationships: 'Beziehungen',
  chapterTitles: 'Kapiteltitel',
}
const MERGE_LABELS = [
  ['neu', 'neu'],
  ['ergaenzt', 'ergänzt'],
  ['unveraendert', 'unverändert'],
  ['konflikt', 'Konflikt'],
  ['offen', 'offen'],
  ['uebersprungen', 'übersprungen'],
  ['nicht_mehr_in_quelle', 'nicht mehr in der Quelle'],
]
export function countsText(counts = {}) {
  if (counts.sections) {
    return Object.entries(counts.sections)
      .map(([sec, c]) => {
        const parts = MERGE_LABELS.filter(([k]) => c[k]).map(([k, label]) => `${c[k]} ${label}`)
        return `${SECTION_LABELS[sec] || sec}: ${parts.join(', ') || '—'}`
      })
      .join(' · ')
  }
  return COUNT_LABELS.filter(([k]) => counts[k]).map(([k, label]) => `${counts[k]} ${label}`).join(' · ') || 'keine Änderungen'
}

export function ImportLog({ rows }) {
  const fmt = (iso) =>
    new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <table className="si-logtable">
      <thead>
        <tr>
          <th>Zeit</th>
          <th>Datei</th>
          <th>Version</th>
          <th>Ergebnis</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.id}>
            <td>{fmt(l.created_at)}</td>
            <td>{l.seed_file}</td>
            <td>{l.seed_version || '—'}</td>
            <td>{countsText(l.counts)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
