import { Outlet } from 'react-router'
import Sidebar from '../components/navigation/Sidebar'
import './AppLayout.css'

export default function AppLayout({ assessmentSession = false }: { assessmentSession?: boolean }) {
  return (
    <div className={assessmentSession ? 'shell assessment-shell' : 'shell'}>
      <a className="skip" href="#main">Skip to content</a>
      {!assessmentSession && <Sidebar />}
      <main id="main" tabIndex={-1}>
        <Outlet />
        <p className="notice">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="9" /><path d="M12 11v6m0-10v2" />
          </svg>
          Clinical validation pending. Physio AI does not diagnose patients.
        </p>
      </main>
    </div>
  )
}
