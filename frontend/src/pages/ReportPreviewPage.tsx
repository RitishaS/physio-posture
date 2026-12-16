import { Link, useParams } from 'react-router'
import Brand from '../components/branding/Brand'
import AssessmentExecutionResults from '../features/assessment/AssessmentExecutionResults'
import {
  assessmentDetails, assessmentStatusName, assessmentTypeName, formatRecordedTime,
} from '../features/assessment/assessmentHistory'
import { useClinicalAssessmentExecution, useClinicalWorkspace } from '../features/assessment/clinicalWorkspace'
import type { AssessmentExecution } from '../features/assessment/executionState'
import type { ClinicalPatient, PatientAssessment } from '../features/auth/clinicalApi'
import './Reports.css'

function ReportDocument({ patient, record, execution, executionLoading, executionError }: {
  patient: ClinicalPatient
  record: PatientAssessment & { patientId: string; patientName: string }
  execution?: AssessmentExecution
  executionLoading: boolean
  executionError?: number
}) {
  return <article className="report-document" aria-labelledby="report-title">
    <header>
      <div className="report-row"><Brand /><span className="preview-badge">Report preview</span></div>
      <h1 id="report-title">Posture Assessment Report</h1>
    </header>
    <section>
      <h2>Patient information</h2>
      <dl>
        <div><dt>Patient name</dt><dd>{patient.full_name}</dd></div>
        <div><dt>Patient ID</dt><dd>{patient.id}</dd></div>
        <div><dt>Date of birth</dt><dd>{patient.date_of_birth}</dd></div>
      </dl>
    </section>
    <section>
      <h2>Assessment information</h2>
      <dl>
        <div><dt>Assessment type</dt><dd>{assessmentTypeName(record)}</dd></div>
        <div><dt>Assessment ID</dt><dd>{record.id}</dd></div>
        <div><dt>Recorded date and time</dt><dd>
          <time dateTime={record.recorded_at}>{formatRecordedTime(record.recorded_at)}</time>
        </dd></div>
        <div><dt>Status</dt><dd>{assessmentStatusName(record)}</dd></div>
      </dl>
    </section>
    <section>
      <h2>Posture snapshot</h2>
      <p className="report-snapshot">No snapshot was saved for this assessment.</p>
    </section>
    {record.kind === 'full' ? execution ? <AssessmentExecutionResults execution={execution} /> :
      <section><h2>Saved assessment details</h2>
        <p>{executionLoading ? 'Loading saved assessment results…' : executionError !== undefined
          ? 'Saved assessment results could not be loaded.' : 'No execution details are available.'}</p>
      </section> :
      <section><h2>Saved assessment details</h2>
        <p>Detailed results are unavailable from the existing history summary.</p>
      </section>}
    <footer>
      <h2>Report limitations</h2>
      <p>Preview angles and detection summaries are unverified and are not clinical measurements. No diagnosis or clinical interpretation is provided.</p>
      <p>PDF export is not available.</p>
    </footer>
  </article>
}

export default function ReportPreviewPage() {
  const { assessmentId } = useParams()
  const workspace = useClinicalWorkspace()
  const details = workspace.data && assessmentDetails(workspace.data, assessmentId)
  const execution = useClinicalAssessmentExecution(details?.record.id, details?.record.kind)
  const back = <Link to="/reports">← Back to Reports</Link>
  if (workspace.loading) return <div className="patients">{back}<p role="status">Loading clinical records…</p></div>
  if (workspace.error !== undefined) return <div className="patients">{back}
    <h1>Clinical records unavailable</h1>
    <p role="alert">{workspace.error === 401 || workspace.error === 403
      ? 'Sign in to view report details.' : 'The report details could not be loaded.'}</p>
    {workspace.error === 401 || workspace.error === 403
      ? <Link className="patient-button primary" to="/login">Sign in</Link>
      : <button className="patient-button" type="button" onClick={workspace.retry}>Retry</button>}
  </div>
  if (!details?.patient) return <div className="patients">
    {back}
    <h1>Assessment not found</h1>
    <p>This assessment is not available in your clinical records.</p>
  </div>

  return <div className="report-preview">
    <nav className="report-row" aria-label="Report navigation">
      {back}
      <Link to={'/history/' + details.record.id}>View Assessment Details →</Link>
    </nav>
    <div className="report-tools">
      <div className="report-row">
        {['Generate PDF', 'Download PDF', 'Print Report'].map(action =>
          <button type="button" key={action} disabled aria-describedby="pdf-help">{action}</button>)}
      </div>
      <p id="pdf-help">On-screen preview only. PDF generation, downloads and printing are unavailable.</p>
    </div>
    {execution.error !== undefined && <p role="alert">Saved assessment results could not be loaded.</p>}
    <ReportDocument patient={details.patient} record={details.record} execution={execution.data}
      executionLoading={execution.loading} executionError={execution.error} />
  </div>
}
