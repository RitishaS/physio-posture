import { useEffect, useRef, useState } from 'react'
import type { DemoPatient } from '../patients/patientData'
import { measurements, views, type Measurement, type View } from './assessmentConfig'

interface Props {
  open: boolean
  patient: DemoPatient
  title: string
  view: View
  selected: readonly Measurement[]
  onBack: () => void
}

export default function AssessmentReview({ open, patient, title, view, selected, onBack }: Props) {
  const [observation, setObservation] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (open) heading.current?.focus() }, [open])
  if (!open) return null
  return <section className="demo-review" aria-labelledby="review-heading">
    <h2 tabIndex={-1} ref={heading} id="review-heading">Assessment Review</h2>
    <p className="patient-notice"><strong>Demo preview only.</strong> No assessment has been recorded.
      Patient consent and recording are unavailable. Use sample records for this review.</p>
    <p>{patient.fullName} · {patient.id} · {title} · {views[view]} view</p>
    <p>Assessment date: Not recorded</p>
    <div className="review-summary">
      <div className="snapshot-empty">Snapshot unavailable<span>No image captured</span></div>
      <section>
        <h3>Selected measurements</h3>
        {!selected.length ? <p>No measurements selected.</p> :
          <table aria-label="Selected measurements">
            <thead><tr><th scope="col">Measurement</th><th scope="col">Value</th><th scope="col">Quality</th></tr></thead>
            <tbody>{selected.map(key => <tr key={key}>
              <th scope="row">{measurements[key]}</th><td>Unavailable</td><td>Unavailable</td>
            </tr>)}</tbody>
          </table>}
      </section>
    </div>
    <div className="patient-field">
      <label htmlFor="observation">Physiotherapist observation</label>
      <textarea id="observation" rows={4} autoComplete="off" spellCheck={false} maxLength={2000}
        aria-describedby="draft-help" value={observation}
        onChange={event => setObservation(event.target.value.slice(0, 2000))} />
      <div className="assessment-row">
        <small id="draft-help">Changing the patient, mode, view or measurements clears this draft. Leaving the assessment or refreshing also clears it.</small>
        <small>{observation.length} / 2,000</small>
      </div>
    </div>
    <div className="assessment-buttons">
      <button type="button" onClick={onBack}>Back to Assessment</button>
      <button disabled aria-describedby="finalize-help">Finalize Assessment</button>
    </div>
    <p id="finalize-help">Finalization is unavailable. A future integration will supply the recorded date, approved snapshot,
      measurement values and quality from the assessment session.</p>
  </section>
}
