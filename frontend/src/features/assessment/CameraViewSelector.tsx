import type { Dispatch } from 'react'
import { views, type View } from './assessmentConfig'
import type { Action } from './assessmentState'

export default function CameraViewSelector({ view, disabled, dispatch }: {
  view: View; disabled: boolean; dispatch: Dispatch<Action>
}) {
  return <fieldset className="view-selector" disabled={disabled} aria-describedby="view-help">
    <legend>Camera view</legend>
    <div>
      {(Object.keys(views) as View[]).map(key => <label key={key}>
        <input type="radio" name="cameraView" value={key} checked={view === key}
          onChange={() => dispatch({ type: 'view', view: key })} />
        <span>{views[key]}</span>
      </label>)}
    </div>
    <p id="view-help">Manual selection. Confirm the actual camera view before any future live assessment.</p>
  </fieldset>
}
