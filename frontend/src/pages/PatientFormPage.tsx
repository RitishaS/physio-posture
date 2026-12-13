import { Link, useParams } from 'react-router'
import { useDemoData } from '../features/demo/DemoDataProvider'
import PatientForm from '../features/patients/PatientForm'
import DemoDataNotice from '../features/patients/DemoDataNotice'

export function MissingPatient() {
  return <div className="patients">
    <h1>Patient not found</h1>
    <p>This demo record is unavailable. Temporary patients reset on refresh.</p>
    <Link to="/patients">Back to patients</Link>
  </div>
}

export default function PatientFormPage() {
  const { patientId } = useParams()
  const { data } = useDemoData()
  const patient = data.patients.find(row => row.id === patientId)
  if (patientId && !patient) return <MissingPatient />
  return <div className="patients">
    <Link to={patient ? '/patients/' + patient.id : '/patients'}>← Back to {patient ? 'patient profile' : 'patients'}</Link>
    <header className="patient-bar">
      <h1>{patient ? 'Edit Patient' : 'Add Patient'}</h1>
      {patient && <strong>{patient.id}</strong>}
    </header>
    <DemoDataNotice />
    <PatientForm key={patientId ?? 'new'} patient={patient} />
  </div>
}
