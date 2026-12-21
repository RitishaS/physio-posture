import { Link, useParams } from 'react-router'
import AssessmentComparisonPanel from '../features/assessment/AssessmentComparisonPanel'
import AssessmentExecutionResults from '../features/assessment/AssessmentExecutionResults'
import SavedStandingResults from '../features/assessment/SavedStandingResults'
import {
  assessmentDetails, assessmentTypeName, earlierAssessments, formatRecordedTime, historyStatus, historyStatuses,
} from '../features/assessment/assessmentHistory'
import { useClinicalWorkspace, useSavedAssessment } from '../features/assessment/clinicalWorkspace'

export default function AssessmentDetailsPage() {
  const { assessmentId } = useParams()
  const workspace = useClinicalWorkspace(true)
  const details = workspace.data && assessmentDetails(workspace.data, assessmentId)
  const saved = useSavedAssessment(details?.record)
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
  if (!workspace.data || !details || !details.patient) return <div className="patients">{back}
    <h1>Assessment not found</h1><p>This assessment is not available in your clinical records.</p>
  </div>

  const { patient, record } = details
  const finalized = saved.data?.data.finalized ?? record.finalized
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
        <div><dt>Status</dt><dd>{historyStatuses[historyStatus({ ...record, finalized })]}</dd></div>
        <div><dt>Review</dt><dd>{finalized ? 'Finalized' : 'Pending'}</dd></div>
        {record.side && record.side !== 'none' && <div><dt>Side</dt><dd>{record.side}</dd></div>}
      </dl>
    </section>
    {saved.loading && <p role="status">Loading saved assessment results…</p>}
    {saved.error !== undefined && <div>
      <p role="alert">Saved assessment results could not be loaded.</p>
      <button type="button" className="patient-button" onClick={saved.reload}>Retry</button>
    </div>}
    {saved.data?.kind === 'full' && <AssessmentExecutionResults
      key={`review:${saved.data.data.id}`}
      execution={saved.data.data}
      onSaved={data => saved.update({ kind: 'full', data })}
      reload={saved.reload} />}
    {saved.data?.kind === 'standing' && <SavedStandingResults assessment={saved.data.data} />}
    {saved.data && <AssessmentComparisonPanel key={record.id} current={saved.data}
      earlier={earlierAssessments(workspace.data.assessments, record)} />}
    <div className="patient-bar">
      <Link className="patient-button primary" to={'/reports/' + record.id + '?kind=' + record.kind}>Preview Report</Link>
    </div>
  </div>
}
