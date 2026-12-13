import { Link, useParams } from 'react-router'
import Brand from '../components/branding/Brand'
import { assessmentDetails, formatRecordedTime } from '../features/assessment/assessmentHistory'
import { postureNames, type DemoAssessment } from '../features/dashboard/dashboardData'
import { useDemoData } from '../features/demo/DemoDataProvider'
import type { DemoPatient } from '../features/patients/patientData'
import './Reports.css'

export function ReportDocument({ patient, record }: { patient: DemoPatient; record: DemoAssessment }) {
  return <article className="report-document" aria-labelledby="report-title">
    <header>
      <div className="report-row"><Brand /><span className="preview-badge">Demo preview only</span></div>
      <h1 id="report-title">Posture Assessment Report</h1>
    </header>
    <section>
      <h2>Patient information</h2>
      <dl>
        <div><dt>Patient name</dt><dd>{patient.fullName}</dd></div>
        <div><dt>Patient ID</dt><dd>{patient.id}</dd></div>
      </dl>
    </section>
    <section>
      <h2>Assessment information</h2>
      <dl>
        <div><dt>Assessment type</dt><dd>{postureNames[record.mode]} Posture</dd></div>
        <div><dt>Assessment ID</dt><dd>{record.id}</dd></div>
        <div><dt>Recorded date and time</dt><dd>
          <time dateTime={record.assessedAt}>{formatRecordedTime(record.assessedAt)}</time>
        </dd></div>
        <div><dt>Camera view</dt><dd>Not recorded</dd></div>
      </dl>
    </section>
    <section>
      <h2>Posture snapshot</h2>
      <p className="report-snapshot">Unavailable</p>
    </section>
    <section>
      <h2>Measurement summary</h2>
      <dl>
        <div><dt>Measurements</dt><dd>Unavailable</dd></div>
        <div><dt>Measurement quality</dt><dd>Unavailable</dd></div>
      </dl>
    </section>
    <section>
      <h2>Physiotherapist observations</h2>
      <p>Not recorded</p>
    </section>
    <footer>
      <h2>Report limitations</h2>
      <p>This demo preview uses synthetic records. Clinical validation pending.
        It provides no diagnosis or clinical interpretation.</p>
    </footer>
  </article>
}

export default function ReportPreviewPage() {
  const { assessmentId } = useParams()
  const { data } = useDemoData()
  const details = assessmentDetails(data, assessmentId)
  const back = <Link to="/reports">← Back to Reports</Link>
  if (!details?.patient) return <div className="patients">
    {back}
    <h1>{details ? 'Patient unavailable' : 'Assessment not found'}</h1>
    <p>This demo report cannot be previewed. Choose another assessment.</p>
    {details && <Link to={'/history/' + details.record.id}>View Assessment Details</Link>}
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
      <p id="pdf-help">Demo preview only. PDF generation, downloads and printing are unavailable until report integration is complete.</p>
    </div>
    <ReportDocument patient={details.patient} record={details.record} />
  </div>
}
