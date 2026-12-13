import { Link, useParams } from 'react-router'
import { assessmentDetails, formatRecordedTime } from '../features/assessment/assessmentHistory'
import { postureNames } from '../features/dashboard/dashboardData'
import { useDemoData } from '../features/demo/DemoDataProvider'

export default function AssessmentDetailsPage() {
  const { assessmentId } = useParams()
  const { data } = useDemoData()
  const details = assessmentDetails(data, assessmentId)
  const back = <Link to="/history">← Back to History</Link>
  if (!details) return <div className="patients">{back}
    <h1>Assessment not found</h1><p>This demo assessment is unavailable.</p>
  </div>
  const { patient, record } = details
  return <div className="patients assessment-details">
    <div className="patient-bar">{back}
      {patient && <Link to={'/patients/' + patient.id}>View Patient Profile →</Link>}
    </div>
    <header className="patient-bar"><h1>Assessment Details</h1><span className="preview-badge">Demo data only</span></header>
    <section className="patient-panel">
      <h2>{postureNames[record.mode]} Posture Assessment</h2>
      <p>{patient?.fullName ?? 'Patient unavailable'} · {record.patientId}</p>
      <dl>
        <div><dt>Assessment ID</dt><dd>{record.id}</dd></div>
        <div><dt>Recorded date and time</dt><dd><time dateTime={record.assessedAt}>{formatRecordedTime(record.assessedAt)}</time></dd></div>
        <div><dt>Camera view</dt><dd>Not recorded</dd></div>
        <div><dt>Snapshot</dt><dd>Unavailable</dd></div>
        <div><dt>Measurements</dt><dd>Unavailable</dd></div>
        <div><dt>Clinical observation</dt><dd>Not recorded</dd></div>
      </dl>
    </section>
    <div className="patient-bar">
      <p id="report-help">Report generation is unavailable in this preview.</p>
      <div className="patient-actions">
        {patient && <Link className="patient-button primary" to={'/reports/' + record.id}>Preview Demo Report</Link>}
        <button className="patient-button" disabled aria-describedby="report-help">Generate Report</button>
      </div>
    </div>
  </div>
}
