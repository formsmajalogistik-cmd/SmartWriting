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
            <td>
              {COUNT_LABELS.filter(([k]) => l.counts?.[k])
                .map(([k, label]) => `${l.counts[k]} ${label}`)
                .join(' · ') || 'keine Änderungen'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
