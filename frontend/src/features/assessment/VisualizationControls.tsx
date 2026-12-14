import type { Dispatch } from 'react'
import { overlays, type Preference } from './assessmentConfig'
import type { Action, AssessmentState } from './assessmentState'

export default function VisualizationControls({ preferences, disabled, dispatch }: {
  preferences: AssessmentState['preferences']; disabled: boolean; dispatch: Dispatch<Action>
}) {
  const keys = [...Object.keys(overlays), 'mirror'] as Preference[]
  return <fieldset disabled={disabled} className="visualization">
    <legend>Visualization</legend>
    {keys.map(key => <label key={key}>
      {key === 'mirror' ? 'Mirror Preview' : overlays[key].label}
      <input type="checkbox" role="switch" name={key} checked={preferences[key]}
        onChange={() => dispatch({ type: 'toggle', key })} />
    </label>)}
    <p>Overlays use the live camera. The selected view does not change when the preview is mirrored.</p>
    <h2>Overlay legend</h2>
    <ul>{Object.values(overlays).map(({ label, color }) =>
      <li key={label}><span aria-hidden="true" style={{ backgroundColor: color }} />{label}</li>)}</ul>
    <p>Red shows alignment differences only. It does not indicate abnormality or a diagnosis.</p>
  </fieldset>
}
