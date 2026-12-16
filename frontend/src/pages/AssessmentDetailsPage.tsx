import { Link, useParams } from 'react-router'
import AssessmentExecutionResults from '../features/assessment/AssessmentExecutionResults'
import {
  assessmentDetails, assessmentStatusName, assessmentTypeName, formatRecordedTime,
} from '../features/assessment/assessmentHistory'
import { useClinicalAssessmentExecution, useClinicalWorkspace } from '../features/assessment/clinicalWorkspace'

export default function AssessmentDetailsPage() {
  const { assessmentId } = useParams()
  const workspace = useClinicalWorkspace()
  const details = workspace.data && assessmentDetails(workspace.data, assessmentId)
  const execution = useClinicalAssessmentExecution(details?.record.id, details?.record.kind)
  const back = <Link to="/history">← Back to History</Link>
  if (workspace.loading) return <div className="patients">{back}<p role="status">Loading clinical records…</p></div>
  if (workspace.error !== undefined) return <div className="patients">{back}
    <h1>Clinical records unavailable</h1>
    <p role="alert">{workspace.error === 401 || workspace.error === 403
      ? 'Sign in to view assessment records.' : 'The assessment records could not be loaded.'}</p>
    {workspace.error === 401 || workspace.error === 403
      ? <Link className="patient-button primary" to="/login">Sign in</Link>
      : <button className="patient-button" type="button" onClick={workspace.retry}>Retry</button>}
  </div>
  if (!details || !details.patient) return <div className="patients">{back}
    <h1>Assessment not found</h1><p>This assessment is not available in your clinical records.</p>
  </div>

  const { patient, record } = details
  return <div className="patients assessment-details">
    <div className="patient-bar">{back}
      <Link to={'/patients/' + patient.id}>View Patient Profile →</Link>
    </div>
    <header className="patient-bar"><h1>Assessment Details</h1></header>
    <section className="patient-panel">
      <h2>{assessmentTypeName(record)}</h2>
      <p>{patient.full_name} · {record.patientId}</p>
      <dl>
        <div><dt>Assessment ID</dt><dd>{record.id}</dd></div>
        <div><dt>Recorded date and time</dt><dd>
          <time dateTime={record.recorded_at}>{formatRecordedTime(record.recorded_at)}</time>
        </dd></div>
        <div><dt>Status</dt><dd>{assessmentStatusName(record)}</dd></div>
        {record.side && <div><dt>Side</dt><dd>{record.side}</dd></div>}
      </dl>
    </section>
    {execution.loading && <p role="status">Loading saved assessment results…</p>}
    {execution.error !== undefined && <p role="alert">Saved assessment results could not be loaded.</p>}
    {execution.data && <AssessmentExecutionResults execution={execution.data} />}
    {record.kind === 'standing' && <section className="patient-panel">
      <h2>Saved assessment details</h2>
      <p>The existing history API provides the recorded view and review status. Detailed results are unavailable here.</p>
    </section>}
    <div className="patient-bar">
      <p id="report-help">PDF report generation is unavailable.</p>
      <div className="patient-actions">
        <Link className="patient-button primary" to={'/reports/' + record.id}>Open Report Preview</Link>
        <button className="patient-button" disabled aria-describedby="report-help">Generate Report</button>
      </div>
    </div>
  </div>
}
