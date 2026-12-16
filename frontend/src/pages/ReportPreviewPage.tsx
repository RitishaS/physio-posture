import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import Brand from '../components/branding/Brand'
import { clinicalApi, ClinicalError, type AssessmentReport, type AssessmentReportSection } from '../features/auth/clinicalApi'
import './Reports.css'

function ReportSection({ section, nested = false }: { section: AssessmentReportSection; nested?: boolean }) {
  const Heading = nested ? 'h3' : 'h2'
  return <section>
    <Heading>{section.title}</Heading>
    {section.message && <p>{section.message}</p>}
    {!!section.fields.length && <dl>
      {section.fields.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>}
    {section.groups.map(group => <ReportSection key={group.title} section={group} nested />)}
  </section>
}

const back = <Link to="/reports">← Back to Reports</Link>

function ReportPreview({ assessmentId, kind }: { assessmentId: string; kind?: AssessmentReport['kind'] }) {
  const [report, setReport] = useState<AssessmentReport>()
  const [error, setError] = useState<number>()
  const [downloadError, setDownloadError] = useState<number>()
  const [downloadPending, setDownloadPending] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const activeDownload = useRef<AbortController>(null)

  function reload() {
    setReport(undefined)
    setError(undefined)
    setDownloadError(undefined)
    setAttempt(value => value + 1)
  }

  useEffect(() => {
    const request = new AbortController()
    void clinicalApi.assessmentReport(assessmentId, kind, request.signal).then(data => {
      if (!request.signal.aborted) setReport(data)
    }).catch(error => {
      if (!request.signal.aborted) setError(error instanceof ClinicalError ? error.status : 503)
    })
    return () => request.abort()
  }, [assessmentId, kind, attempt])

  useEffect(() => () => activeDownload.current?.abort(), [])

  async function download(source: AssessmentReport) {
    if (activeDownload.current) return
    const request = new AbortController()
    activeDownload.current = request
    setDownloadError(undefined)
    setDownloadPending(true)
    try {
      const file = await clinicalApi.assessmentReportPdf(source, request.signal)
      if (request.signal.aborted) return
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = 'assessment-' + source.assessment_id + '.pdf'
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch (error) {
      if (!request.signal.aborted) setDownloadError(error instanceof ClinicalError ? error.status : 503)
    } finally {
      activeDownload.current = null
      if (!request.signal.aborted) setDownloadPending(false)
    }
  }

  if (error !== undefined) {
    const needsSignIn = error === 401 || error === 403
    const missing = error === 404 || error === 422
    return <div className="patients">{back}
      <h1>{missing ? 'Assessment not found' : 'Report unavailable'}</h1>
      <p role="alert">{needsSignIn ? 'Sign in to view report details.' : missing
        ? 'This assessment is not available in your clinical records.' : error === 409
          ? 'Choose the assessment from the Reports list.' : 'The report could not be loaded.'}</p>
      {needsSignIn ? <Link className="patient-button primary" to="/login">Sign in</Link>
        : !missing && error !== 409 && <button className="patient-button" type="button" onClick={reload}>Retry</button>}
    </div>
  }
  if (!report) return <div className="patients">{back}<p role="status">Loading assessment report…</p></div>

  return <div className="report-preview">
    <nav className="report-row" aria-label="Report navigation">
      {back}
      <Link to={'/history/' + report.assessment_id}>View Assessment Details →</Link>
    </nav>
    <div className="report-tools">
      <div className="report-row">
        <button className="patient-button primary" type="button" disabled={downloadPending || downloadError === 409}
          onClick={() => void download(report)}>{downloadPending ? 'Generating PDF…' : 'Download PDF'}</button>
        <button className="patient-button" type="button" onClick={() => window.print()}>Print Report</button>
        {downloadError === 409 && <button className="patient-button" type="button" onClick={reload}>Reload preview</button>}
      </div>
      {downloadError !== undefined && <p role="alert">{downloadError === 409
        ? 'This assessment changed. Reload the preview to download the updated PDF.'
        : downloadError === 422 ? 'The PDF font cannot display some saved text. Use Print Report to save it as PDF.'
        : [401, 403].includes(downloadError) ? 'Sign in again to download the PDF.'
          : 'The PDF could not be downloaded. Try again.'}</p>}
    </div>
    <article className="report-document" aria-labelledby="report-title">
      <header>
        <Brand />
        <h1 id="report-title">Posture Assessment Report</h1>
      </header>
      {report.sections.map(section => <ReportSection key={section.title} section={section} />)}
    </article>
  </div>
}

export default function ReportPreviewPage() {
  const { assessmentId } = useParams()
  const [search] = useSearchParams()
  const parameter = search.get('kind')
  const kind = parameter === 'full' || parameter === 'standing' ? parameter : undefined
  return <ReportPreview key={assessmentId + ':' + kind} assessmentId={assessmentId ?? ''} kind={kind} />
}
