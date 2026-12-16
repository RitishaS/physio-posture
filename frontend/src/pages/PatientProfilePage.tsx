import { Link, useParams } from 'react-router'
import { useDemoData } from '../features/demo/DemoDataProvider'
import { ageAt } from '../features/patients/patientData'
import DemoDataNotice from '../features/patients/DemoDataNotice'
import PatientAssessmentHistory from '../features/patients/PatientAssessmentHistory'
import { MissingPatient } from './PatientFormPage'
import { isClinicalPatientId } from '../features/patients/clinicalPatientRoute'
import ClinicalPatientProfile from './ClinicalPatientProfile'

export default function PatientProfilePage() {
  const { patientId } = useParams()
  const { data, today } = useDemoData()
  const patient = data.patients.find(row => row.id === patientId)
  if (!patient) return isClinicalPatientId(patientId)
    ? <ClinicalPatientProfile key={patientId} patientId={patientId} today={today} /> : <MissingPatient />
  const dob = patient.dateOfBirth.split('-').reverse().join('/')
  const age = ageAt(patient.dateOfBirth, today)
  return <div className="patients">
    <Link to="/demo/patients">← Back to demo patients</Link>
    <header className="patient-bar">
      <div><h1>Patient profile</h1><p>{patient.id}</p></div>
      <div className="patient-actions">
        <Link className="patient-button" to={'/patients/' + patient.id + '/edit'}>Edit Patient</Link>
        <Link className="patient-button" to={'/patients/' + patient.id + '/self-assessment'}>Edit Self-Assessment</Link>
        <Link className="patient-button primary" to={'/patients/' + patient.id + '/assessment'}>Start Assessment</Link>
      </div>
    </header>
    <DemoDataNotice />
    <div className="profile">
      <section className="patient-panel">
        <h2>{patient.fullName}</h2>
        <dl>
          <div><dt>Date of birth</dt><dd><time dateTime={patient.dateOfBirth}>{dob}</time> ({age} {age === 1 ? 'year' : 'years'})</dd></div>
          <div><dt>Gender</dt><dd>{patient.gender || 'Not provided'}</dd></div>
          <div><dt>Contact number</dt><dd>{patient.contactNumber || 'Not provided'}</dd></div>
          <div><dt>Email</dt><dd>{patient.email || 'Not provided'}</dd></div>
        </dl>
      </section>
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
