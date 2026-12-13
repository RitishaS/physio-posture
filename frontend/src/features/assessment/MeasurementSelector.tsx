import type { Dispatch } from 'react'
import { measurements, type Measurement } from './assessmentConfig'
import type { Action } from './assessmentState'

export default function MeasurementSelector({ options, selected, disabled, dispatch }: {
  options: readonly Measurement[]; selected: readonly Measurement[]; disabled: boolean; dispatch: Dispatch<Action>
}) {
  return <fieldset className="measurement-selector" disabled={disabled}>
    <legend>Measurements <span>Provisional</span></legend>
    <div className="assessment-row">
      <p role="status">{selected.length} selected · Measurement processing is unavailable.</p>
      <div className="assessment-buttons">
        <button disabled={selected.length === options.length} onClick={() => dispatch({ type: 'all' })}>Select All</button>
        <button disabled={!selected.length} onClick={() => dispatch({ type: 'clear' })}>Clear All</button>
      </div>
    </div>
    <div className="measurement-options">
      {options.map(key => <label key={key}>
        <input type="checkbox" name={key} checked={selected.includes(key)}
          onChange={() => dispatch({ type: 'measurement', key })} />
        {measurements[key]}
      </label>)}
    </div>
    {!!selected.length && <dl>{selected.map(key => <div key={key}>
      <dt>{measurements[key]}</dt><dd>Unavailable</dd>
    </div>)}</dl>}
  </fieldset>
}
