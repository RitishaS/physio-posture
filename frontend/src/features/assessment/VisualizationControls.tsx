import type { Dispatch } from 'react'
import { overlays, type Preference } from './assessmentConfig'
import type { Action, AssessmentState } from './assessmentState'

const labels = {
  skeleton: overlays.skeleton.label,
  landmarks: 'Show all landmarks',
  reference: overlays.reference.label,
  deviation: overlays.deviation.label,
  mirror: 'Mirror Preview',
} satisfies Record<Preference, string>

export default function VisualizationControls({ preferences, disabled, dispatch }: {
  preferences: AssessmentState['preferences']; disabled: boolean; dispatch: Dispatch<Action>
}) {
  const keys = Object.keys(labels) as Preference[]
  return <fieldset disabled={disabled} className="visualization">
    <legend>Visualization</legend>
    {keys.map(key => <label key={key}>
      {labels[key]}
      <input type="checkbox" role="switch" name={key} checked={preferences[key]}
        onChange={() => dispatch({ type: 'toggle', key })} />
    </label>)}
    <p>Show all landmarks displays up to 33 visible points. Turn on Skeleton to connect them. Mirroring leaves the selected view unchanged.</p>
    <h2>Overlay legend</h2>
    <ul>{Object.values(overlays).map(({ label, color }) =>
      <li key={label}><span aria-hidden="true" style={{ backgroundColor: color }} />{label}</li>)}</ul>
    <p>Red shows alignment differences only. It does not indicate abnormality or a diagnosis.</p>
  </fieldset>
}
