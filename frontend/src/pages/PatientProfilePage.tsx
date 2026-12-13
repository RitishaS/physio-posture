import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useDemoData } from '../features/demo/DemoDataProvider'
import { ageAt } from '../features/patients/patientData'
import DemoDataNotice from '../features/patients/DemoDataNotice'
import ConsentStatus from '../features/patients/ConsentStatus'
import PatientAssessmentHistory from '../features/patients/PatientAssessmentHistory'
import AssessmentCard from '../features/dashboard/AssessmentCard'
import { MissingPatient } from './PatientFormPage'

export default function PatientProfilePage() {
  const { patientId } = useParams()
  const { data, today } = useDemoData()
  const [choosing, setChoosing] = useState(false)
  const start = useRef<HTMLButtonElement>(null)
  const patient = data.patients.find(row => row.id === patientId)
  if (!patient) return <MissingPatient />
  const dob = patient.dateOfBirth.split('-').reverse().join('/')
  const age = ageAt(patient.dateOfBirth, today)
  return <div className="patients">
    <Link to="/patients">← Back to patients</Link>
    <header className="patient-bar">
      <div><h1>Patient profile</h1><p>{patient.id}</p></div>
      <div className="patient-actions">
        <Link className="patient-button" to={'/patients/' + patient.id + '/edit'}>Edit Patient</Link>
        <button className="patient-button primary" ref={start} aria-expanded={choosing}
          aria-controls="assessment-choice" onClick={() => setChoosing(!choosing)}>Start New Assessment</button>
      </div>
    </header>
    <DemoDataNotice />
    <section id="assessment-choice" className="patient-panel" hidden={!choosing}>
      <div className="patient-bar">
        <h2>Choose assessment type</h2>
        <button className="patient-clear" onClick={() => { setChoosing(false); start.current?.focus() }}>Cancel</button>
      </div>
      <p>Preview only. Choose Standing or Sitting to explore settings. No assessment is recorded.</p>
      <div className="posture-links">
        <AssessmentCard mode="standing" patientId={patient.id} />
        <AssessmentCard mode="sitting" patientId={patient.id} />
      </div>
    </section>
    <div className="patient-grid profile">
      <section className="patient-panel">
        <h2>{patient.fullName}</h2>
        <dl>
          <div><dt>Date of birth</dt><dd><time dateTime={patient.dateOfBirth}>{dob}</time> ({age} {age === 1 ? 'year' : 'years'})</dd></div>
          <div><dt>Gender</dt><dd>{patient.gender || 'Not provided'}</dd></div>
          <div><dt>Contact number</dt><dd>{patient.contactNumber || 'Not provided'}</dd></div>
          <div><dt>Email</dt><dd>{patient.email || 'Not provided'}</dd></div>
        </dl>
      </section>
      <ConsentStatus patient={patient} />
    </div>
    <section className="patient-panel clinical">
      <h2>Clinical information</h2>
      <dl>
        <div><dt>Presenting complaint</dt><dd>{patient.presentingComplaint || 'Not provided'}</dd></div>
        <div><dt>Relevant medical history</dt><dd>{patient.medicalHistory || 'Not provided'}</dd></div>
      </dl>
    </section>
    <PatientAssessmentHistory id={patient.id} />
  </div>
}
