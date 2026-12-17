import { Link } from 'react-router'
import { summarizeClinicalWorkspace, useClinicalWorkspace } from '../features/assessment/clinicalWorkspace'
import OverviewCard from '../features/dashboard/OverviewCard'
import RecentAssessments from '../features/dashboard/RecentAssessments'
import './DashboardPage.css'

export default function DashboardPage() {
  const { data, error, loading, retry } = useClinicalWorkspace()
  const summary = data && summarizeClinicalWorkspace(data, new Date())
  return (
    <div className="dashboard">
      <header className="dashboard-heading">
        <div>
          <p id="dashboard-note">Clinical records</p>
          <h1>Welcome back</h1>
          <p>Here's an overview of your practice.</p>
        </div>
        <Link className="add-patient" to="/patients/new">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Add Patient
        </Link>
      </header>

      {loading && <p role="status">Loading clinical records…</p>}
      {error !== undefined && <section className="dashboard-surface dashboard-message">
        <p role="alert">{error === 401 || error === 403 ? 'Sign in to view your clinical records.' :
          'Clinical records could not be loaded.'}</p>
        {error === 401 || error === 403
          ? <Link to="/login">Sign in</Link>
          : <button type="button" onClick={retry}>Retry</button>}
      </section>}
      {summary && <>
        <dl className="metrics" aria-label="Practice overview" aria-describedby="dashboard-note">
          <OverviewCard label="Total patients" value={summary.totalPatients}
            icon="M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 4q6 4 0 8m2 3q3 1 3 6" />
          <OverviewCard label="Total assessments" value={summary.totalAssessments}
            icon="M9 5H5v16h14V5h-4M9 3h6v4H9zM8 13l3 3 5-6" />
          <OverviewCard label="Today's assessments" value={summary.todaysAssessments}
            icon="M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5" />
        </dl>
        {summary.totalPatients === 0 && <p>No patients yet.</p>}
        <RecentAssessments rows={summary.recentAssessments} />
      </>}
    </div>
  )
}
