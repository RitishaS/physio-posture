import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { clinicalApi, ClinicalError, type PatientRecord } from '../features/auth/clinicalApi'
import { useDemoData } from '../features/demo/DemoDataProvider'
import ClinicalPatientForm from '../features/patients/ClinicalPatientForm'
import PatientForm from '../features/patients/PatientForm'
import DemoDataNotice from '../features/patients/DemoDataNotice'
import { isClinicalPatientId } from '../features/patients/clinicalPatientRoute'

export function MissingPatient() {
  return <div className="patients">
    <h1>Patient not found</h1>
    <p>Check the patient ID or return to the patient directory.</p>
    <Link to="/patients">Back to patients</Link>
  </div>
}

export default function PatientFormPage() {
  const { patientId } = useParams()
  if (patientId && !isClinicalPatientId(patientId)) return <DemoPatientFormPage />
  return <RegisteredPatientForm key={patientId ?? 'new'} patientId={patientId} />
}

function RegisteredPatientForm({ patientId }: { patientId?: string }) {
  const [loaded, setLoaded] = useState<{ patient?: PatientRecord; csrf: string }>()
  const [error, setError] = useState<number>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    void Promise.all([
      clinicalApi.session(request.signal),
      patientId ? clinicalApi.patient(patientId, request.signal) : undefined,
    ]).then(([session, patient]) => {
      if (!request.signal.aborted) setLoaded({ csrf: session.csrf_token, patient })
    }).catch(failure => {
      if (!request.signal.aborted) setError(failure instanceof ClinicalError ? failure.status : 503)
    })
    return () => request.abort()
  }, [patientId, attempt])

  return <div className="patients">
    <Link to={patientId ? '/patients/' + patientId : '/patients'}>← Back to {patientId ? 'patient profile' : 'patients'}</Link>
    <header className="patient-bar"><h1>{patientId ? 'Edit Patient' : 'Add Patient'}</h1></header>
    {loaded ? <ClinicalPatientForm patient={loaded.patient} csrf={loaded.csrf} /> : <section className="patient-panel">
      {error === undefined ? <p role="status">Loading patient form…</p> : <>
        <p role="alert">{error === 401 ? 'Sign in to manage patient records.' : error === 404 ? 'Patient not found.' :
          error === 403 ? 'You don’t have access to this patient form.' : 'The patient form couldn’t be loaded.'}</p>
        <div className="patient-actions">
          {error === 401 && <Link className="patient-button primary" to="/clinician/sign-in"
            state={{ patientId, patientForm: true }}>Sign in</Link>}
          {![401, 403, 404].includes(error) && <button className="patient-button" type="button" onClick={() => {
            setError(undefined)
            setAttempt(previous => previous + 1)
          }}>Retry</button>}
        </div>
      </>}
    </section>}
  </div>
}

export function DemoPatientFormPage() {
  const { patientId } = useParams()
  const { data } = useDemoData()
  const patient = data.patients.find(row => row.id === patientId)
  if (patientId && !patient) return <MissingPatient />
  return <div className="patients">
    <Link to={patient ? '/patients/' + patient.id : '/demo/patients'}>← Back to {patient ? 'patient profile' : 'demo patients'}</Link>
    <header className="patient-bar">
      <h1>{patient ? 'Edit Patient' : 'Add Patient'}</h1>
      {patient && <strong>{patient.id}</strong>}
    </header>
    <DemoDataNotice />
    <PatientForm key={patientId ?? 'new'} patient={patient} />
  </div>
}
