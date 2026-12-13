import { useDemoData } from '../features/demo/DemoDataProvider'
import { Link } from 'react-router'
import AssessmentCard from '../features/dashboard/AssessmentCard'
import OverviewCard from '../features/dashboard/OverviewCard'
import RecentAssessments from '../features/dashboard/RecentAssessments'
import { summarizeDashboard } from '../features/dashboard/dashboardData'
import './DashboardPage.css'

export default function DashboardPage() {
  const { data, today } = useDemoData()
  const summary = summarizeDashboard(data, today)
  return (
    <div className="dashboard">
      <header className="dashboard-heading">
        <div>
          <h1>Welcome back</h1>
          <p>Here's an overview of your practice.</p>
        </div>
        <p id="demo-note">Demo data only</p>
      </header>

      <dl className="metrics" aria-label="Practice overview" aria-describedby="demo-note">
        <OverviewCard label="Total patients" value={summary.totalPatients}
          icon="M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 4q6 4 0 8m2 3q3 1 3 6" />
        <OverviewCard label="Total assessments" value={summary.totalAssessments}
          icon="M9 5H5v16h14V5h-4M9 3h6v4H9zM8 13l3 3 5-6" />
        <OverviewCard label="Today's assessments" value={summary.todaysAssessments}
          icon="M3 5h18v16H3zM7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5" />
      </dl>
      {summary.totalPatients === 0 && <p>No patients yet.</p>}

      <section className="quick-actions">
        <h2>Quick actions</h2>
        <Link to="/assessments"><span aria-hidden="true">+</span> New assessment</Link>
        <Link className="add-patient" to="/patients/new">Add Patient</Link>
      </section>

      <section>
        <div className="posture-heading">
          <h2>Posture assessments</h2>
          <p>Preview only. Configure Standing or Sitting posture settings.</p>
        </div>
        <div className="posture-links">
          <AssessmentCard mode="standing" />
          <AssessmentCard mode="sitting" />
        </div>
      </section>
      <RecentAssessments rows={summary.recentAssessments} />
    </div>
  )
}
