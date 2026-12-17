import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import PatientAssessmentComparison from '../features/assessment/PatientAssessmentComparison'
import { formatRecordedTime, historyStatus, historyStatuses } from '../features/assessment/assessmentHistory'
import { clinicalApi, ClinicalError, type PatientAssessment, type PatientProfile } from '../features/auth/clinicalApi'
import { ageAt } from '../features/patients/patientData'

export default function ClinicalPatientProfile({ patientId, today }: { patientId: string; today: Date }) {
  const [patient, setPatient] = useState<PatientProfile>()
  const [error, setError] = useState<number>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    void clinicalApi.patientProfile(patientId, request.signal, true).then(value => {
      if (!request.signal.aborted) setPatient(value)
    }).catch(error => {
      if (!request.signal.aborted) setError(error instanceof ClinicalError ? error.status : 503)
    })
    return () => request.abort()
  }, [patientId, attempt])

  const profile = '/patients/' + patientId
  const [latest, ...previous] = patient?.assessments ?? []
  return <div className="patients">
    <Link to="/patients">← Back to patients</Link>
    <header className="patient-bar">
      <div><h1>Patient profile</h1>{patient && <p>{patient.full_name}</p>}</div>
      {patient && <div className="patient-actions">
        <Link className="patient-button" to={profile + '/edit'}>Edit Patient</Link>
        <Link className="patient-button" to={profile + '/self-assessment'}>Edit Self-Assessment</Link>
        <Link className="patient-button primary" to={profile + '/assessment'}>Start New Assessment</Link>
      </div>}
    </header>
    {patient ? <>
      <div className="patient-grid profile">
        <section className="patient-panel patient-details">
          <h2>Personal information</h2>
          <dl>
            <div><dt>Patient ID</dt><dd>{patient.id}</dd></div>
            <div><dt>Date of birth</dt><dd><time dateTime={patient.date_of_birth}>{patient.date_of_birth.split('-').reverse().join('/')}</time></dd></div>
            <div><dt>Age</dt><dd>{ageAt(patient.date_of_birth, today) ?? 'Not recorded'}</dd></div>
            <div><dt>Gender</dt><dd>{patient.gender ?? 'Not recorded'}</dd></div>
            <div><dt>Contact number</dt><dd>{patient.contact_number ?? 'Not recorded'}</dd></div>
            <div><dt>Height</dt><dd>{patient.height_cm == null ? 'Not recorded' : `${patient.height_cm} cm`}</dd></div>
            <div><dt>Weight</dt><dd>{patient.weight_kg == null ? 'Not recorded' : `${patient.weight_kg} kg`}</dd></div>
          </dl>
        </section>
        <section className="patient-panel clinical">
          <h2>Medical history</h2>
          <p className="patient-note">{patient.medical_history ?? 'Not recorded'}</p>
          <h2>Health issues</h2>
          <p className="patient-note">{patient.health_issues ?? 'Not recorded'}</p>
          <dl><div><dt>Patient-reported pain level</dt><dd>{patient.pain_level ?? 'Not recorded'}</dd></div></dl>
        </section>
      </div>
      <section className="patient-panel">
        <h2>Latest assessment</h2>
        {latest ? <AssessmentDetails assessment={latest} /> : <p>No assessments recorded yet.</p>}
      </section>
      <section className="patient-panel">
        <h2>Previous assessments</h2>
        {previous.length ? <ul className="patient-assessment-list">
          {previous.map(assessment => <li key={`${assessment.kind}:${assessment.id}`}><AssessmentDetails assessment={assessment} /></li>)}
        </ul> : <p>No earlier assessments recorded.</p>}
      </section>
      <PatientAssessmentComparison patientId={patient.id} assessments={patient.assessments} />
    </> : <section className="patient-panel">
      {error === undefined ? <p role="status">Loading patient…</p> : <>
        <p role="alert">{error === 401 ? 'Sign in to open this patient profile.' : error === 404 ? 'Patient not found.'
          : error === 403 ? 'You don’t have access to this patient profile.' : 'The patient profile couldn’t be loaded.'}</p>
        {error === 401 && <Link to="/clinician/sign-in" state={{ patientId }}>Sign in</Link>}
        {![401, 403, 404].includes(error) && <button type="button" className="patient-button" onClick={() => {
          setError(undefined)
          setAttempt(previous => previous + 1)
        }}>Retry</button>}
      </>}
    </section>}
  </div>
}

function AssessmentDetails({ assessment }: { assessment: PatientAssessment }) {
  const title = assessment.kind === 'full' ? 'Full Assessment' : 'Standing Posture Assessment'
  const status = historyStatuses[historyStatus(assessment)]
  const view = assessment.view === 'lateral' ? `lateral ${assessment.side}` : assessment.view
  return <p className="patient-assessment-summary">
    <strong>{title}{view ? ` (${view})` : ''}</strong>
    <time dateTime={assessment.recorded_at}>{formatRecordedTime(assessment.recorded_at)}</time>
    <span>{status} · {assessment.finalized ? 'Review finalized' : 'Review pending'}</span>
    <Link to={'/history/' + assessment.id}>View Details</Link>
  </p>
}
