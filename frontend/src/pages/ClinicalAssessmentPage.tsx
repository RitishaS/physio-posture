import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import AssessmentExecution from '../features/assessment/AssessmentExecution'
import { clinicalApi, ClinicalError, type ClinicalPatient } from '../features/auth/clinicalApi'
import { emptyConfig, staticPosture, type SelfAssessmentConfig } from '../features/self-assessment/selfAssessment'
import { useDemoData } from '../features/demo/DemoDataProvider'
import { isClinicalPatientId } from '../features/patients/clinicalPatientRoute'
import { MissingPatient } from './PatientFormPage'

interface LoadedAssessment {
  patient: ClinicalPatient
  config: SelfAssessmentConfig
  csrf: string
}

export default function ClinicalAssessmentPage() {
  const { patientId } = useParams()
  const { data, selfAssessments } = useDemoData()
  const demo = data.patients.find(patient => patient.id === patientId)
  if (demo) return <AssessmentExecution key={demo.id} patient={{ id: demo.id, full_name: demo.fullName }}
    config={selfAssessments[demo.id] ?? emptyConfig} />
  if (!isClinicalPatientId(patientId)) return <MissingPatient />
  return <RegisteredAssessment key={patientId} patientId={patientId} />
}

function RegisteredAssessment({ patientId }: { patientId: string }) {
  const [loaded, setLoaded] = useState<LoadedAssessment>()
  const [error, setError] = useState<number>()
  const [attempt, setAttempt] = useState(0)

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

  if (loaded) return <AssessmentExecution patient={loaded.patient} config={loaded.config} clinical={loaded} />
  return <div className="assessment execution-page">
    <h1>Pose Execution Session</h1>
    {error === undefined ? <p role="status">Loading patient assessment schedule…</p> : <>
      <p role="alert">{error === 401 ? 'Sign in to start this assessment.' : error === 403
        ? 'You do not have access to this patient.' : error === 404 ? 'Patient not found.'
          : 'Patient assessment settings could not be loaded.'}</p>
      <div className="assessment-buttons">
        {error === 401 && <Link to="/clinician/sign-in" state={{ patientId, assessment: true }}>Clinician sign in</Link>}
        {![401, 403, 404].includes(error) && <button type="button" onClick={() => {
          setLoaded(undefined)
          setError(undefined)
          setAttempt(previous => previous + 1)
        }}>Retry</button>}
        <Link to={'/patients/' + patientId}>Back to patient profile</Link>
      </div>
    </>}
  </div>
}
