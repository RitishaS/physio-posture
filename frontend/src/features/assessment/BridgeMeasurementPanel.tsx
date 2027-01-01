import { useSyncExternalStore } from 'react'
import { bridgeChannels, bridgePreview, type BridgeSide } from '../../../../shared/pose/bridgeMeasurements'
import { defaultMeasurementVisibility } from '../../../../shared/pose/measurementQuality'
import { channelKey } from '../../../../shared/pose/standingVisualization'
import type { BridgeLive } from './bridgeLive'
import { liveSettings } from './standingLive'
import { LiveMeasurementControls } from './StandingMeasurementPanel'

export function BridgeCameraSide({ side, onChange, disabled }: {
  side?: BridgeSide
  onChange: (side: BridgeSide) => void
  disabled: boolean
}) {
  return <fieldset className="view-selector" aria-describedby="bridge-view-help" disabled={disabled}>
    <legend>Bridge camera view</legend>
    <div>
      {(['left', 'right'] as const).map(value => <label key={value}>
        <input type="radio" name="bridgeCameraSide" value={value} checked={side === value}
          onChange={() => onChange(value)} />
        <span>{value === 'left' ? 'Left Side' : 'Right Side'}</span>
      </label>)}
    </div>
    <p id="bridge-view-help">Place a level camera at hip height, perpendicular to the patient’s side.
      Select the side nearest the camera and keep the whole body and near foot in view.
      Check the overlay for landmark jumps or side swaps.</p>
  </fieldset>
}

export default function BridgeMeasurementPanel({ live, side, selected, onSelect, disabled }: {
  live: BridgeLive
  side?: BridgeSide
  selected: readonly string[]
  onSelect: (keys: readonly string[]) => void
  disabled: boolean
}) {
  const { rows, issue, retained, footInclination, footChange } = useSyncExternalStore(live.subscribe, live.snapshot, live.snapshot)
  const channels = side ? bridgeChannels(side) : undefined
  const labels = bridgePreview.map(({ id, label }, i) => ({ key: channels ? channelKey(channels[i].key) : id, label }))
  const previous = retained?.side === side && !rows.length ? retained : undefined
  const values = bridgePreview.map(({ id }, i) => id !== 'ankle' && previous ? previous.medians[id] : rows[i]?.median ?? null)
  const details = labels.map((_, i) => {
    if (!side) return 'Select the camera-facing side.'
    if (previous && values[i] !== null) return 'Last valid reading'
    const row = rows[i]
    if (!row) return issue ?? 'Waiting for a fresh camera frame.'
    if (row.reason === 'knee-not-above-ankle') return 'Keep the knee above the ankle in the camera view.'
    if (row.reason === 'ambiguous-direction') return 'Check the lateral view of the shoulder and ankle.'
    if (row.reason === 'visibility-below-threshold') return `Landmark visibility is below ${defaultMeasurementVisibility.toFixed(2)}.`
    if (row.reason === 'degenerate-vector') return 'Required landmarks overlap.'
    if (row.reason) return 'Check the required landmarks and camera framing.'
    if (row.median === null) return `Waiting for ${liveSettings.minValidSamples} valid frames (${row.samples} so far).`
  })
  return <LiveMeasurementControls values={values} rows={labels} selected={selected} disabled={disabled || !side}
    currentFrames={rows.map(row => row.current)} details={details} showAvailable={!previous}
    onSelectAll={() => onSelect(labels.map(({ key }) => key))} onClear={() => onSelect([])}
    onToggle={key => onSelect(selected.includes(key) ? selected.filter(value => value !== key) : [...selected, key])}
    sourceId="bridge-source" validationLabel="Unvalidated 2D measurements">
    {issue && previous && <p role="status">{issue}</p>}
    {footInclination != null && <p>Heel-to-toe inclination {footInclination.toFixed(1)}°
      {footChange != null && <span> · Change since first valid frame {footChange.toFixed(1)}°</span>}</p>}
  </LiveMeasurementControls>
}
