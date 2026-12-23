import { useMemo, useState, useSyncExternalStore, type Dispatch, type ReactNode } from 'react'
import { defaultMeasurementVisibility } from '../../../../shared/pose/measurementQuality'
import { standingDisplayCatalogue, type StandingView } from '../../../../shared/standing/observations'
import { channelKey } from '../../../../shared/pose/standingVisualization'
import { liveSettings, type LiveReading, type StandingLive } from './standingLive'
import type { SelectionAction } from './standingSelection'

const anteriorRows = standingDisplayCatalogue('anterior')

export default function StandingMeasurementPanel({ live, view, selected, dispatch, disabled }: {
  live: StandingLive
  view: StandingView
  selected: readonly string[]
  dispatch: Dispatch<SelectionAction>
  disabled: boolean
}) {
  const rows = useMemo(() => standingDisplayCatalogue(view).map(row => ({
    key: channelKey(row), label: row.label + (row.side === 'bilateral' ? '' : ' · ' + row.side),
  })), [view])
  const [showDiagnostics, setShowDiagnostics] = useState(false)
  const values = useSyncExternalStore(live.subscribe, live.snapshot)
  return <LiveMeasurementControls values={values} rows={rows} selected={selected} disabled={disabled}
    onSelectAll={() => dispatch({ type: 'all', view })} onClear={() => dispatch({ type: 'clear' })}
    onToggle={key => dispatch({ type: 'toggle', view, key })} sourceId="standing-source"
    validationLabel="Unvalidated image-plane geometric proxies">
    {view === 'anterior' && !disabled && <details className="standing-diagnostics"
      onToggle={event => setShowDiagnostics(event.currentTarget.open)}>
      <summary>Anterior measurement diagnostics</summary>
      {showDiagnostics && <AnteriorDiagnostics live={live} />}
    </details>}
  </LiveMeasurementControls>
}

export function LiveMeasurementControls({
  values, rows, selected, disabled, onSelectAll, onClear, onToggle, sourceId, validationLabel,
  showAvailable, currentFrames, details, children,
}: {
  values: readonly LiveReading[]
  rows: readonly { key: string; label: string }[]
  selected: readonly string[]
  disabled: boolean
  onSelectAll: () => void
  onClear: () => void
  onToggle: (key: string) => void
  sourceId: string
  validationLabel: string
  showAvailable?: boolean
  currentFrames?: readonly LiveReading[]
  details?: readonly (string | undefined)[]
  children?: ReactNode
}) {
  return <fieldset className="standing-controls" disabled={disabled}>
    <legend>Show angles on camera</legend>
    <p id={sourceId}>Camera labels show the current frame. The list shows <b>rolling medians</b>
      {' '}over {liveSettings.windowMs / 1000} seconds with at least {liveSettings.minValidSamples} valid samples.
      {currentFrames && ' A valid current-frame angle is shown while the median is unavailable.'}</p>
    <div className="standing-actions assessment-buttons">
      <span role="status">{selected.length} of {rows.length} selected</span>
      <button type="button" disabled={selected.length === rows.length} onClick={onSelectAll}>Select All</button>
      <button type="button" disabled={!selected.length} onClick={onClear}>Clear All</button>
    </div>
    <ul className="standing-live-values" aria-label="Rolling median angles" aria-describedby={sourceId}>
      {rows.map(({ key, label }, i) => {
        const value = values[i]
        const current = currentFrames?.[i]
        return <li key={key}>
          <label>
            <input type="checkbox" checked={selected.includes(key)}
              onChange={() => onToggle(key)} />
            {label}
          </label>
          <strong>{value != null ? value.toFixed(1) + '°' + (showAvailable ? ' · Available' : '')
            : current != null ? current.toFixed(1) + '° · Current frame' : 'Unavailable'}</strong>
          {details?.[i] && <small className="measurement-unavailable-detail">{details[i]}</small>}
        </li>
      })}
    </ul>
    <p>{validationLabel}</p>
    {children}
  </fieldset>
}

function AnteriorDiagnostics({ live }: { live: StandingLive }) {
  const diagnostic = useSyncExternalStore(live.subscribeDiagnostics, live.diagnosticSnapshot)
  if (!diagnostic) return <p>Waiting for a fresh Anterior pose.</p>

  return <>
    <p>Latest checked frame. The image bounds are 0–1 and the minimum visibility is {defaultMeasurementVisibility.toFixed(2)}.
      {' '}This view stays in your browser and clears when closed.</p>
    <div className="standing-diagnostics-table">
      <table aria-label="Anterior landmark checks">
        <thead><tr><th scope="col">Landmark</th><th scope="col">X</th><th scope="col">Y</th><th scope="col">Visibility</th></tr></thead>
        <tbody>{diagnostic.points.map(point => <tr key={point.side + point.landmark}>
          <th scope="row">{point.side} {point.landmark}</th>
          <td>{diagnosticValue(point.x)}</td><td>{diagnosticValue(point.y)}</td><td>{diagnosticValue(point.visibility)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <ul>{diagnostic.measurements.map(({ frame, rolling, medianAvailable, waitingForNewerFrame }) => {
      const label = anteriorRows.find(row => channelKey(row) === channelKey(frame))?.label ?? frame.proxy
      const frameStatus = frame.availability === 'available' ? frame.value.toFixed(2) + '°'
        : frame.reason.replaceAll('-', ' ')
      const count = rolling ? `${rolling.validSampleCount}/${rolling.totalSampleCount} valid samples` : 'No samples'
      const medianStatus = medianAvailable ? 'Available' :
        frame.availability === 'unavailable' ? 'Waiting for valid landmarks' :
          waitingForNewerFrame ? 'Waiting for a newer frame' : rolling?.reason?.replaceAll('-', ' ') ?? 'Unavailable'
      return <li key={channelKey(frame)}>
        <strong>{label}{frame.side === 'bilateral' ? '' : ' · ' + frame.side}</strong>
        <p>Frame check — {frameStatus}. Rolling median — {medianStatus} ({count}).</p>
      </li>
    })}</ul>
  </>
}

function diagnosticValue(value: number | undefined) {
  return value === undefined ? 'Missing' : String(value)
}
