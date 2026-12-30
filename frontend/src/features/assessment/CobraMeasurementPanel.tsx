import { useSyncExternalStore } from 'react'
import { cobraChannels, cobraMeasurements, type CobraSide } from '../../../../shared/pose/cobraMeasurements'
import { defaultMeasurementVisibility } from '../../../../shared/pose/measurementQuality'
import { channelKey } from '../../../../shared/pose/standingVisualization'
import type { CobraFrameIssue, CobraLive, CobraReadingIssue } from './cobraLive'
import { liveSettings } from './standingLive'
import { LiveMeasurementControls } from './StandingMeasurementPanel'

const unavailableDescriptions = {
  'waiting-for-frame': 'Waiting for a fresh pose frame.',
  'no-person': 'Bring the near side of the body into view.',
  'stale-frame': 'Pose frames are arriving too slowly. Try the Lite pose model.',
  'invalid-image-dimensions': 'Waiting for valid camera dimensions.',
  'waiting-for-newer-frame': 'Waiting for a newer pose frame.',
  'missing-image-landmark': 'A required landmark is missing.',
  'missing-image-coordinate': 'A required landmark has no image coordinates.',
  'non-finite-image-coordinate': 'A required landmark has invalid image coordinates.',
  'image-landmark-out-of-frame': 'A required landmark is outside the camera frame.',
  'missing-visibility': 'A required landmark has no visibility score.',
  'non-finite-visibility': 'A required landmark has an invalid visibility score.',
  'visibility-out-of-range': 'A required landmark has an invalid visibility score.',
  'visibility-below-threshold': `A required landmark is below ${defaultMeasurementVisibility.toFixed(2)} visibility.`,
  'invalid-visibility-threshold': 'The landmark visibility check could not run.',
  'degenerate-vector': 'Required landmarks overlap in the camera view.',
  'non-finite-calculation': 'The current landmarks do not produce a finite angle.',
  'ambiguous-reversal': 'The current landmarks do not define a unique angle.',
} satisfies Record<CobraFrameIssue | CobraReadingIssue, string>

export function CobraCameraSide({ side, onChange, disabled }: {
  side?: CobraSide
  onChange: (side: CobraSide) => void
  disabled: boolean
}) {
  return <fieldset className="view-selector" aria-describedby="cobra-view-help" disabled={disabled}>
    <legend>Cobra camera view</legend>
    <div>
      {(['left', 'right'] as const).map(value => <label key={value}>
        <input type="radio" name="cobraCameraSide" value={value} checked={side === value}
          onChange={() => onChange(value)} />
        <span>{value === 'left' ? 'Left Side' : 'Right Side'}</span>
      </label>)}
    </div>
    <p id="cobra-view-help">Place the camera to the side and select the side of the patient closest to it.
      Keep the near shoulder, arm, hip, leg and foot in frame.</p>
  </fieldset>
}

export default function CobraMeasurementPanel({ live, side, selected, onSelect, disabled }: {
  live: CobraLive
  side?: CobraSide
  selected: readonly string[]
  onSelect: (keys: readonly string[]) => void
  disabled: boolean
}) {
  const { channels: readings, frameIssue, retained } = useSyncExternalStore(live.subscribe, live.snapshot)
  const channels = side ? cobraChannels(side) : undefined
  const rows = cobraMeasurements.map(({ id, label }, i) => ({ key: channels ? channelKey(channels[i].key) : id, label }))
  const previous = retained && retained.side === side && !readings.some(row => row.median !== null)
    ? retained.medians : undefined
  const showingPrevious = !!previous && !readings.length
  const details = rows.map((_, i) => {
    if (!side) return 'Select the camera-facing side.'
    const reading = readings[i]
    const last = previous?.[cobraMeasurements[i].id]
    if (last != null) {
      return showingPrevious ? 'Last valid reading' : `Last valid reading · ${last.toFixed(1)}°`
    }
    if (frameIssue) return unavailableDescriptions[frameIssue]
    if (!reading) return unavailableDescriptions['waiting-for-frame']
    if (reading.issue) return unavailableDescriptions[reading.issue]
    if (reading.median === null) {
      return `Rolling median needs ${liveSettings.minValidSamples} valid frames (${reading.validSamples} so far).`
    }
  })
  const values = showingPrevious ? cobraMeasurements.map(({ id }) => previous[id]) : readings.map(row => row.median)
  return <LiveMeasurementControls values={values} rows={rows} selected={selected}
    disabled={disabled || !side} currentFrames={readings.map(row => row.current)} details={details}
    onSelectAll={() => onSelect(rows.map(({ key }) => key))} onClear={() => onSelect([])}
    onToggle={key => onSelect(selected.includes(key) ? selected.filter(value => value !== key) : [...selected, key])}
    sourceId="cobra-source" validationLabel="Unvalidated 2D geometric measurements" showAvailable={!showingPrevious} />
}
