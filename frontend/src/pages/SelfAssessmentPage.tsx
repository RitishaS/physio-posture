import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { clinicalApi, ClinicalError, type ClinicalPatient } from '../features/auth/clinicalApi'
import { useDemoData } from '../features/demo/DemoDataProvider'
import { isClinicalPatientId } from '../features/patients/clinicalPatientRoute'
import SelfAssessmentEditor from '../features/self-assessment/SelfAssessmentEditor'
import { emptyConfig, staticPosture, type SelfAssessmentConfig } from '../features/self-assessment/selfAssessment'
import { MissingPatient } from './PatientFormPage'
import '../features/self-assessment/SelfAssessment.css'

export default function SelfAssessmentPage() {
  const { patientId } = useParams()
  const { data, selfAssessments, updateSelfAssessment } = useDemoData()
  const patient = data.patients.find(row => row.id === patientId)
  if (patient) return <div className="patients">
    <AssessmentHeading name={patient.fullName} />
    <p className="patient-notice"><strong>Demo data only.</strong> Changes reset on refresh.{' '}
      <Link to="/patients">Open the patient directory</Link>
    </p>
    <SelfAssessmentEditor key={patient.id} profilePath={'/patients/' + patient.id}
      config={selfAssessments[patient.id] ?? emptyConfig} save={async config => {
        const saved = { ...config, revision: config.revision + 1 }
        updateSelfAssessment(patient.id, saved)
        return saved
      }} />
  </div>
  if (isClinicalPatientId(patientId)) return <ClinicalSelfAssessment key={patientId} patientId={patientId} />
  return <MissingPatient />
}

function AssessmentHeading({ name }: { name?: string }) {
  return <header className="patient-bar">
    <div><h1>Self Assessment List</h1>{name && <p>{name}</p>}</div>
  </header>
}

function ClinicalSelfAssessment({ patientId }: { patientId: string }) {
  const [loaded, setLoaded] = useState<{ patient: ClinicalPatient; csrf: string; config: SelfAssessmentConfig }>()
  const [error, setError] = useState<number>()
  const [attempt, setAttempt] = useState(0)
  const profilePath = '/patients/' + patientId
  const signIn = { patientId, selfAssessment: true as const }

  function reload() {
    setError(undefined)
    setLoaded(undefined)
    setAttempt(previous => previous + 1)
  }

  useEffect(() => {
    const request = new AbortController()
    void Promise.all([
      clinicalApi.patient(patientId, request.signal),
      clinicalApi.session(request.signal),
      clinicalApi.selfAssessment(patientId, staticPosture.category, request.signal),
    ]).then(([patient, session, config]) => {
      if (!request.signal.aborted) setLoaded({ patient, csrf: session.csrf_token, config })
    }).catch(error => {
      if (!request.signal.aborted) setError(error instanceof ClinicalError ? error.status : 503)
    })
    return () => request.abort()
  }, [patientId, attempt])

  return <div className="patients">
    <AssessmentHeading name={loaded?.patient.full_name} />
    {loaded ? <SelfAssessmentEditor profilePath={profilePath} config={loaded.config} reload={reload} signIn={signIn}
      save={config => clinicalApi.saveSelfAssessment(patientId, staticPosture.category, config, loaded.csrf)} />
      : <section className="patient-panel">
        {error === undefined && <p role="status">Loading self-assessment…</p>}
        {error === 401 && <p role="alert">Sign in to open this patient’s self-assessment list.</p>}
        {error === 404 && <p role="alert">Patient not found.</p>}
        {error === 403 && <p role="alert">You don’t have access to this patient’s self-assessment list.</p>}
        {error !== undefined && ![401, 403, 404].includes(error) && <p role="alert">The list couldn’t be loaded.</p>}
        <div className="patient-actions">
          {error === 401 && <Link className="patient-button primary" to="/clinician/sign-in" state={signIn}>Sign in</Link>}
          {error !== undefined && ![401, 403, 404].includes(error) && <button type="button" className="patient-button" onClick={reload}>Retry</button>}
          <Link className="patient-button" to={profilePath}>Close</Link>
        </div>
      </section>}
  </div>
}
