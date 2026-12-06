import { useRef, useState } from 'react'
import { ChevronDown, ChevronUp, GripVertical, Plus, X } from 'lucide-react'
import { moveItem } from '../lib/titles.js'

// A repeatable list of short text entries (e.g. recurring descriptors).
// Each entry is removable; new entries are added via the input (Enter or +).
//
// Props:
//   label, placeholder, hint
//   value    — string[]
//   onChange(nextArray)
//   warnOnAdd(value) — optional; returns a confirm() message to show before
//                      adding (null/undefined = add without asking)
//   reorderable      — optional; entries can be dragged, or moved with the
//                      up/down buttons (those also work by keyboard and touch,
//                      where HTML drag & drop does not)
//   firstLabel       — optional badge on the first entry (e.g. "Haupttitel")
export default function ListField({
  label,
  placeholder,
  hint,
  value,
  onChange,
  warnOnAdd,
  reorderable = false,
  firstLabel,
}) {
  const [draft, setDraft] = useState('')
  const [dragOver, setDragOver] = useState(null)
  const dragFrom = useRef(null)
  const items = Array.isArray(value) ? value : []

  function add() {
    const v = draft.trim()
    if (!v) return
    const warning = warnOnAdd?.(v)
    if (warning && !window.confirm(warning)) return
    onChange([...items, v])
    setDraft('')
  }
  function remove(i) {
    onChange(items.filter((_, idx) => idx !== i))
  }
  function move(from, to) {
    if (to < 0 || to >= items.length || from === to) return
    onChange(moveItem(items, from, to))
  }
  const dnd = (i) =>
    reorderable
      ? {
          draggable: true,
          onDragStart: (e) => {
            dragFrom.current = i
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', String(i))
          },
          onDragOver: (e) => {
            e.preventDefault()
            setDragOver(i)
          },
          onDragLeave: () => setDragOver((d) => (d === i ? null : d)),
          onDrop: (e) => {
            e.preventDefault()
            setDragOver(null)
            if (dragFrom.current != null) move(dragFrom.current, i)
            dragFrom.current = null
          },
          onDragEnd: () => {
            dragFrom.current = null
            setDragOver(null)
          },
        }
      : {}

  return (
    <div className="field list-field">
      <span>{label}</span>
      {hint && <p className="hint list-hint">{hint}</p>}
      {items.length > 0 && (
        <ul className={`list-entries ${reorderable ? 'reorderable' : ''}`}>
          {items.map((entry, i) => (
            <li key={`${i}:${entry}`} className={`list-entry ${dragOver === i ? 'drag-over' : ''}`} {...dnd(i)}>
              <span className="list-entry-text" title={entry}>{entry}</span>
              {firstLabel && i === 0 && <em className="list-first">{firstLabel}</em>}
              {reorderable && (
                <>
                  <GripVertical size={13} className="list-grip" aria-hidden="true" />
                  <button
                    type="button"
                    className="chip-remove"
                    title="Nach oben"
                    aria-label={`„${entry}“ nach oben`}
                    disabled={i === 0}
                    onClick={() => move(i, i - 1)}
                  >
                    <ChevronUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="chip-remove"
                    title="Nach unten"
                    aria-label={`„${entry}“ nach unten`}
                    disabled={i === items.length - 1}
                    onClick={() => move(i, i + 1)}
                  >
                    <ChevronDown size={14} />
                  </button>
                </>
              )}
              <button
                type="button"
                className="chip-remove"
                title="Entfernen"
                aria-label="Entfernen"
                onClick={() => remove(i)}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="list-add">
        <input
          type="text"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <button type="button" className="toggle" onClick={add} disabled={!draft.trim()} aria-label="Hinzufügen">
          <Plus size={15} />
        </button>
      </div>
    </div>
  )
}
