import { useLocation, useNavigate } from 'react-router'
import { isClinicalPatientId } from '../features/patients/clinicalPatientRoute'
import LoginPage from './LoginPage'

function secureSignInUrl(): URL | undefined {
  if (typeof window === 'undefined' || window.location.protocol !== 'http:') return
  const configured = import.meta.env.VITE_PHYSIO_CLINIC_HTTPS_ORIGIN
  if (!configured || !URL.canParse(configured)) return
  const clinic = new URL(configured)
  if (clinic.protocol !== 'https:' || clinic.href !== clinic.origin + '/') return
  return new URL('/login', clinic.origin)
}

export default function ClinicianSignInPage() {
  const navigate = useNavigate()
  const { state } = useLocation()
  const patientId = state?.patientId
  const suffix = state?.patientForm === true ? '/edit' : state?.selfAssessment === true ? '/self-assessment' :
    state?.assessment === true ? '/assessment' : ''
  const destination = isClinicalPatientId(patientId)
    ? `/patients/${patientId}${suffix}` : state?.patientForm === true ? '/patients/new' : '/patients'
  const secureUrl = secureSignInUrl()
  if (secureUrl) return <main className="login" id="main" tabIndex={-1}>
    <div className="login-panel">
      <h1>Secure clinician sign-in</h1>
      <p>Open the clinic’s HTTPS address to sign in.</p>
      <a href={secureUrl.href}>Open secure sign-in</a>
    </div>
  </main>
  return <LoginPage onClinicianSignIn={() => navigate(destination, { replace: true })} />
}
