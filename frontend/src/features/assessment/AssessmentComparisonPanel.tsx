import { decimal } from './standingMeasurementPresentation'
import { useState } from 'react'
import { compareAssessments } from './assessmentComparison'
import { formatRecordedTime, historyStatus, historyStatuses } from './assessmentHistory'
import { useSavedAssessment, type ClinicalAssessmentRecord, type SavedAssessment } from './clinicalWorkspace'

export default function AssessmentComparisonPanel({ current, earlier }: {
  current: SavedAssessment
  earlier: ClinicalAssessmentRecord[]
}) {
  const [selection, setSelection] = useState('')
  const previous = earlier.find(record => record.id === selection) ?? earlier[0]
  const saved = useSavedAssessment(previous)
  const rows = saved.data ? compareAssessments(saved.data, current) : []
  const hasComparison = rows.some(row => row.previous !== undefined && row.current !== undefined)

  return <section className="patient-panel assessment-comparison" aria-labelledby="assessment-comparison-title">
    <h2 id="assessment-comparison-title">Previous vs Current Assessment</h2>
    {!previous ? <p>No earlier assessment with this type and view is available for this patient.</p> : <>
      <label className="patient-field">
        Previous assessment
        <select value={previous.id} onChange={event => setSelection(event.target.value)}>
          {earlier.map(record => <option key={record.id} value={record.id}>
            {formatRecordedTime(record.recorded_at)} · {historyStatuses[historyStatus(record)]}
          </option>)}
        </select>
      </label>
      {current.kind === 'full' && <p>Saved image-plane preview angles are unverified.</p>}
      {rows.some(row => row.experimental) && <p>Experimental image-plane medians are clinically unvalidated.</p>}
      {saved.loading && <p role="status">Loading previous assessment…</p>}
      {saved.error !== undefined && <p role="alert">The previous assessment could not be loaded.</p>}
      {saved.data && !hasComparison && <p role="status">No comparable saved measurements for these assessments.</p>}
      {!!rows.length && <div className="assessment-comparison-table">
        <table aria-label="Previous and current measurements">
          <thead><tr>
            <th scope="col">Measurement</th><th scope="col">Previous</th><th scope="col">Current</th>
            <th scope="col">Change</th>
          </tr></thead>
          {[false, true].map(group => <tbody key={String(group)} className={group ? 'experimental-comparison' : 'standard-comparison'}>
          {group && rows.some(row => row.experimental) && <tr><th scope="rowgroup" colSpan={4}>Experimental Standing medians</th></tr>}
          {rows.filter(row => !!row.experimental === group).map(({ key, label, previous, current, unit, experimental, ambiguous, previousReason, currentReason }) => {
            const display = (value?: number, reason?: string) => experimental
              ? value === undefined ? reason ?? 'Unavailable' : decimal(value) + unit
              : formatMeasurement(value, unit)
            const change = !ambiguous && previous !== undefined && current !== undefined ? current - previous : undefined
            return <tr key={key}>
              <th scope="row">{label}</th><td>{display(previous, previousReason)}</td>
              <td>{display(current, currentReason)}</td><td>{ambiguous ? 'Ambiguous angular difference' :
                experimental ? display(change) : formatMeasurement(change, unit, true)}</td>
            </tr>
          })}</tbody>)}
        </table>
      </div>}
    </>}
  </section>
}

function formatMeasurement(value: number | undefined, unit: string, signed = false) {
  if (value === undefined || !Number.isFinite(value)) return 'Unavailable'
  const formatted = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: unit === '°' ? 1 : 6,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }).format(value)
  return unit === '°' ? formatted + unit : `${formatted} ${unit}`
}
