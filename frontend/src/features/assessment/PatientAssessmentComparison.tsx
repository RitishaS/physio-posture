import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import {
  clinicalApi, ClinicalError, type AssessmentComparison, type ComparisonAssessment, type PatientAssessment,
} from '../auth/clinicalApi'
import { assessmentTypeName, formatRecordedTime, historyStatus } from './assessmentHistory'
import { downloadReportPdf } from './downloadReportPdf'

function assessmentKey(record: PatientAssessment) {
  return record.kind + ':' + record.id
}

export default function PatientAssessmentComparison({ patientId, assessments }: {
  patientId: string
  assessments: PatientAssessment[]
}) {
  const eligible = assessments.filter(record => historyStatus(record) === 'completed')
  const [first, setFirst] = useState(eligible[1] ? assessmentKey(eligible[1]) : '')
  const [second, setSecond] = useState(eligible[0] ? assessmentKey(eligible[0]) : '')
  const [selection, setSelection] = useState<{ first: PatientAssessment; second: PatientAssessment }>()
  const firstRecord = eligible.find(record => assessmentKey(record) === first)
  const secondRecord = eligible.find(record => assessmentKey(record) === second)

  const options = (other: string) => eligible.map(record => <option key={assessmentKey(record)}
    value={assessmentKey(record)} disabled={assessmentKey(record) === other}>
    {formatRecordedTime(record.recorded_at)} · {assessmentTypeName(record)}
    {record.side && record.side !== 'none' ? ` (${record.side})` : ''} · {record.id.slice(0, 8)}
  </option>)

  return <section className="patient-panel assessment-comparison" aria-labelledby="patient-comparison-title">
    <h2 id="patient-comparison-title">Assessment comparison</h2>
    {eligible.length < 2 ? <p>At least two completed assessments are needed to compare results.</p> : <>
      <form onSubmit={event => {
        event.preventDefault()
        if (firstRecord && secondRecord && first !== second) setSelection({ first: firstRecord, second: secondRecord })
      }}>
        <div className="patient-grid">
          <div className="patient-field">
            <label htmlFor="comparison-first">First assessment</label>
            <select id="comparison-first" value={first} onChange={event => {
              setFirst(event.target.value)
              setSelection(undefined)
            }}>{options(second)}</select>
          </div>
          <div className="patient-field">
            <label htmlFor="comparison-second">Second assessment</label>
            <select id="comparison-second" value={second} onChange={event => {
              setSecond(event.target.value)
              setSelection(undefined)
            }}>{options(first)}</select>
          </div>
        </div>
        <p>The older assessment is shown as Previous.</p>
        <button className="patient-button primary" type="submit"
          disabled={!firstRecord || !secondRecord || first === second}>Compare Assessments</button>
      </form>
      {selection && <ComparisonPreview key={first + ':' + second} patientId={patientId} selection={selection} />}
    </>}
  </section>
}

function ComparisonPreview({ patientId, selection }: {
  patientId: string
  selection: { first: PatientAssessment; second: PatientAssessment }
}) {
  const [report, setReport] = useState<AssessmentComparison>()
  const [error, setError] = useState<number>()
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<number>()
  const activeDownload = useRef<AbortController>(null)

  useEffect(() => {
    const request = new AbortController()
    setReport(undefined)
    setError(undefined)
    setDownloadError(undefined)
    void clinicalApi.comparePatientAssessments(patientId, selection.first, selection.second, request.signal).then(report => {
      if (!request.signal.aborted) setReport(report)
    }).catch(error => {
      if (!request.signal.aborted) setError(error instanceof ClinicalError ? error.status : 503)
    })
    return () => {
      request.abort()
      activeDownload.current?.abort()
    }
  }, [patientId, selection])

  async function download(source: AssessmentComparison) {
    if (activeDownload.current) return
    const request = new AbortController()
    activeDownload.current = request
    setDownloading(true)
    setDownloadError(undefined)
    try {
      const file = await clinicalApi.assessmentComparisonPdf(source, request.signal)
      if (!request.signal.aborted) downloadReportPdf(file, `assessment-comparison-${source.previous.id}-${source.current.id}.pdf`)
    } catch (error) {
      if (!request.signal.aborted) setDownloadError(error instanceof ClinicalError ? error.status : 503)
    } finally {
      activeDownload.current = null
      setDownloading(false)
    }
  }

  if (error !== undefined) return <p role="alert">{error === 409
    ? 'Both assessments must be completed before they can be compared.'
    : 'The assessment comparison could not be loaded. Select the assessments and try again.'}</p>
  if (!report) return <p role="status">Loading assessment comparison…</p>

  return <section className="patient-comparison-preview" aria-labelledby="patient-comparison-report-title">
    <header className="patient-bar">
      <h3 id="patient-comparison-report-title">Comparison report</h3>
      <button className="patient-button" type="button" disabled={downloading || downloadError === 409}
        onClick={() => void download(report)}>{downloading ? 'Generating PDF…' : 'Download Comparison PDF'}</button>
    </header>
    {downloadError !== undefined && <p role="alert">{downloadError === 409
      ? 'An assessment changed. Compare the assessments again before downloading.'
      : downloadError === 422 ? 'The PDF font cannot display some saved text.'
        : 'The comparison PDF could not be downloaded. Try again.'}</p>}
    <div className="patient-grid comparison-pair">
      <AssessmentSummary side="Previous" assessment={report.previous} />
      <AssessmentSummary side="Current" assessment={report.current} />
    </div>
    <p>{report.rows.some(row => row.comparable) ? 'Difference is current minus previous.'
      : 'No comparable saved numeric measurements.'}</p>
    {!!report.rows.length && <div className="assessment-comparison-table" tabIndex={0}
      role="region" aria-label="Measurement comparison">
      <table aria-label="Previous and current assessment measurements">
        <thead><tr>
          <th scope="col">Parameter</th><th scope="col">Previous value</th>
          <th scope="col">Current value</th><th scope="col">Difference</th>
        </tr></thead>
        <tbody>{report.rows.map(row => <tr key={row.parameter}>
          <th scope="row">{row.parameter}</th><td>{row.previous}</td>
          <td>{row.current}</td><td>{row.difference}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>
}

function AssessmentSummary({ side, assessment }: { side: 'Previous' | 'Current'; assessment: ComparisonAssessment }) {
  return <div className="patient-panel comparison-assessment">
    <h4>{side} assessment</h4>
    <p>{assessment.title} · <time dateTime={assessment.recorded_at}>{formatRecordedTime(assessment.recorded_at)}</time></p>
    <div className="comparison-image">No posture image was saved for this assessment.</div>
    <Link to={'/reports/' + assessment.id + '?kind=' + assessment.kind}>Open {side.toLowerCase()} report</Link>
  </div>
}
