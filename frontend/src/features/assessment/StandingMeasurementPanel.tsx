import { useMemo, useState, useSyncExternalStore, type Dispatch } from 'react'
import { defaultMeasurementVisibility } from '../../../../shared/pose/measurementQuality'
import { standingDisplayCatalogue, type StandingView } from '../../../../shared/standing/observations'
import { channelKey } from '../../../../shared/pose/standingVisualization'
import { liveSettings, type StandingLive } from './standingLive'
import type { SelectionAction } from './standingSelection'

const anteriorRows = standingDisplayCatalogue('anterior')

export default function StandingMeasurementPanel({ live, view, selected, dispatch, disabled }: {
  live: StandingLive
  view: StandingView
  selected: readonly string[]
  dispatch: Dispatch<SelectionAction>
  disabled: boolean
}) {
  const values = useSyncExternalStore(live.subscribe, live.snapshot)
  const rows = useMemo(() => standingDisplayCatalogue(view), [view])
  const [showDiagnostics, setShowDiagnostics] = useState(false)
  return <fieldset className="standing-controls" disabled={disabled}>
    <legend>Show angles on camera</legend>
    <p id="standing-source">Camera labels show the current frame. The list shows <b>rolling medians</b>
      {' '}over {liveSettings.windowMs / 1000} seconds with at least {liveSettings.minValidSamples} valid samples.</p>
    <div className="standing-actions assessment-buttons">
      <span role="status">{selected.length} of {rows.length} selected</span>
      <button type="button" disabled={selected.length === rows.length}
        onClick={() => dispatch({ type: 'all', view })}>Select All</button>
      <button type="button" disabled={!selected.length}
        onClick={() => dispatch({ type: 'clear' })}>Clear All</button>
    </div>
    <ul className="standing-live-values" aria-label="Rolling median angles" aria-describedby="standing-source">
      {rows.map((row, i) => {
        const key = channelKey(row)
        const value = values[i]
        return <li key={key}>
          <label>
            <input type="checkbox" checked={selected.includes(key)}
              onChange={() => dispatch({ type: 'toggle', view, key })} />
            {row.label}{row.side === 'bilateral' ? '' : ' · ' + row.side}
          </label>
          <strong>{value == null ? 'Unavailable' : value.toFixed(1) + '°'}</strong>
        </li>
      })}
    </ul>
    <p>Unvalidated image-plane geometric proxies</p>
    {view === 'anterior' && !disabled && <details className="standing-diagnostics"
      onToggle={event => setShowDiagnostics(event.currentTarget.open)}>
      <summary>Anterior measurement diagnostics</summary>
      {showDiagnostics && <AnteriorDiagnostics live={live} />}
    </details>}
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
