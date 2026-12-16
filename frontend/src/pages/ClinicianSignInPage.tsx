import { useLocation, useNavigate } from 'react-router'
import { isClinicalPatientId } from '../features/patients/clinicalPatientRoute'
import LoginPage from './LoginPage'

export default function ClinicianSignInPage() {
  const navigate = useNavigate()
  const { state } = useLocation()
  const patientId = state?.patientId
  const suffix = state?.patientForm === true ? '/edit' : state?.selfAssessment === true ? '/self-assessment' :
    state?.assessment === true ? '/assessment' : ''
  const destination = isClinicalPatientId(patientId)
    ? `/patients/${patientId}${suffix}` : state?.patientForm === true ? '/patients/new' : '/patients'
  return <LoginPage onClinicianSignIn={() => navigate(destination, { replace: true })} />
}
