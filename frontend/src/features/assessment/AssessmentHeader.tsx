import { Link } from 'react-router'
import type { DemoPatient } from '../patients/patientData'

interface Props {
  title: string
  patients: readonly DemoPatient[]
  patient?: DemoPatient
  expired: boolean
  onSelect: (id: string) => void
}

export default function AssessmentHeader({ title, patients, patient, expired, onSelect }: Props) {
  return <header className="assessment-heading">
    <div className="assessment-row">
      {patient ? <Link className="back" to={'/patients/' + patient.id}>← Back to patient profile</Link>
        : <Link className="back" to="/assessments">← Back to assessments</Link>}
      <span className="preview-badge">Demo · Preview only</span>
    </div>
    <div className="assessment-row">
      <h1>{title}</h1>
      {patients.length > 0 && <label className="assessment-patient">
        <span>{patient ? 'Demo patient ' + patient.id : 'Select a demo patient'}</span>
        <select value={patient?.id ?? ''} onChange={event => onSelect(event.target.value)}
          aria-describedby="patient-hint">
          <option disabled value="">Choose a patient</option>
          {patients.map(row => <option value={row.id} key={row.id}>{row.fullName} · {row.id}</option>)}
        </select>
      </label>}
    </div>
    {expired && <p role="alert">Patient not found. This demo record may have expired on refresh. Choose another patient or <Link to="/patients">return to patients</Link>.</p>}
    {!patients.length ? <p>No demo patients available. <Link to="/patients/new">Add Patient</Link></p> :
      <p id="patient-hint">{patient ? 'Changing patients resets preview settings.' : 'Choose a patient to configure this preview.'}</p>}
  </header>
}
