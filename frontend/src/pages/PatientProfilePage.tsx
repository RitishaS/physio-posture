import { useParams } from 'react-router'
import { isClinicalPatientId } from '../features/patients/clinicalPatientRoute'
import ClinicalPatientProfile from './ClinicalPatientProfile'
import { MissingPatient } from './PatientFormPage'

export default function PatientProfilePage() {
  const { patientId } = useParams()
  if (!isClinicalPatientId(patientId)) return <MissingPatient />
  return <ClinicalPatientProfile key={patientId} patientId={patientId} today={new Date()} />
}
