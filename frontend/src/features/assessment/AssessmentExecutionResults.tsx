import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { clinicalApi, ClinicalError } from '../auth/clinicalApi'
import StandingSavedMeasurements from './StandingSavedMeasurements'
import { assessmentNames, staticPosture } from '../self-assessment/selfAssessment'
import { measurements, standing } from './assessmentConfig'
import { availableNumber } from './assessmentComparison'
import type { AssessmentExecution } from './executionState'
import { cervicalAvailability, isCervical, executionView, savedBridgeReadings, savedCobraReadings, unavailableReasons } from './executionState'

export default function AssessmentExecutionResults({ execution, onSaved, reload }: {
  execution: AssessmentExecution
  onSaved: (record: AssessmentExecution) => void
  reload: () => void
}) {
  const editable = execution.status !== 'in_progress' && !execution.finalized
  const [observations, setObservations] = useState<Record<number, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<number>()
  const [notice, setNotice] = useState('')
  const activeRequest = useRef<AbortController>(null)
  useEffect(() => () => activeRequest.current?.abort(), [])

  async function saveReview(finalized: boolean) {
    if (!editable || activeRequest.current) return
    const request = new AbortController()
    activeRequest.current = request
    setSaving(true)
    setError(undefined)
    setNotice('')
    try {
      const { csrf_token } = await clinicalApi.session(request.signal)
      const results = execution.results.map(result => ({
        ...result, observation: observations[result.sequence] ?? result.observation,
      }))
      const updated = await clinicalApi.saveAssessmentExecution(
        execution.id, execution.revision, execution.status, results, csrf_token, finalized, request.signal,
      )
      if (!request.signal.aborted) {
        onSaved(updated)
        setObservations({})
        setNotice(finalized ? 'Review finalized.' : 'Review saved.')
      }
    } catch (failure) {
      if (!request.signal.aborted) setError(failure instanceof ClinicalError ? failure.status : 503)
    } finally {
      activeRequest.current = null
      if (!request.signal.aborted) setSaving(false)
    }
  }

  return <section aria-label="Saved assessment results">
    <h2>Assessment results</h2>
    {!execution.results.length ? <p>No step results are available.</p> :
      <ol>{execution.results.map(result => <li key={result.sequence}>
        <h3>{result.sequence}. {assessmentNames.get(result.assessment_id) ?? result.assessment_id}</h3>
        <dl>
          <div><dt>Status</dt><dd>{result.status}</dd></div>
          <div><dt>Configured duration</dt><dd>{result.duration_seconds} sec</dd></div>
          <div><dt>Elapsed</dt><dd>{result.elapsed_seconds} sec</dd></div>
          <div><dt>Attempts</dt><dd>{result.attempts}</dd></div>
          {result.flexibility_type && <div><dt>Focus area</dt><dd>{
            staticPosture.flexibilityTypes.find(type => type.id === result.flexibility_type)?.name ?? result.flexibility_type
          }</dd></div>}
          <div><dt>Detection</dt><dd>{result.detected_samples} detected samples, {result.missing_samples} missing;
            {` ${result.landmark_count} maximum landmarks`}</dd></div>
          <div><dt>Result quality</dt><dd>{result.quality_status}; not clinically validated</dd></div>
          <div><dt>Availability</dt><dd>{unavailableReasons[result.unavailable_reason]}</dd></div>
          {isCervical(result.assessment_id)
            ? <div><dt>Cervical ROM</dt><dd>{cervicalAvailability}</dd></div>
            : <div><dt>{result.assessment_id === 'bridge' ? 'Unvalidated 2D measurements' : 'Image-plane preview angles'}</dt>
              <dd>{savedAngles(result)}</dd></div>}
          {!editable && <div><dt>Physiotherapist observation</dt><dd>{result.observation || 'Not recorded'}</dd></div>}
        </dl>
        <StandingSavedMeasurements result={result} />
        {editable && <label className="patient-field">
          Physiotherapist observation for step {result.sequence}
          <textarea rows={3} maxLength={2000} disabled={saving}
            value={observations[result.sequence] ?? result.observation}
            onChange={event => {
              const value = event.target.value
              setObservations(previous => ({ ...previous, [result.sequence]: value }))
              setNotice('')
            }} />
        </label>}
      </li>)}</ol>}
    {editable && <div className="patient-actions">
      <button className="patient-button" type="button" disabled={saving || error === 409 || !Object.keys(observations).length}
        onClick={() => void saveReview(false)}>{saving ? 'Saving…' : 'Save review'}</button>
      <button className="patient-button primary" type="button" disabled={saving || error === 409}
        onClick={() => void saveReview(true)}>Approve and finalize</button>
    </div>}
    {notice && <p role="status">{notice}</p>}
    {error !== undefined && <div>
      <p role="alert">{error === 409 ? 'The saved review changed. Reload the assessment before editing.'
        : error === 401 || error === 403 ? 'Sign in again to save this review.' : 'The review could not be saved.'}</p>
      {error === 409 && <button type="button" className="patient-button" onClick={reload}>Reload assessment</button>}
      {(error === 401 || error === 403) && <Link to="/login">Sign in</Link>}
    </div>}
  </section>
}

function savedAngles(result: AssessmentExecution['results'][number]) {
  if (result.assessment_id === 'bridge') {
    return <ul className="execution-measurements">{savedBridgeReadings(result.bridge_measurements).map(row =>
      <li key={row.label}>{row.label} · {row.value}{row.details && ' · ' + row.details}</li>
    )}</ul>
  }
  if (result.assessment_id === 'cobra') {
    return <ul className="execution-measurements">{savedCobraReadings(result.cobra_measurements).map(row =>
      <li key={row.label}>{row.label} · {row.value}{row.details && ' · ' + row.details}</li>
    )}</ul>
  }
  const view = executionView(result.assessment_id)
  if (!view) return 'Unavailable'
  return <ul className="execution-measurements">{standing.options[view].map(key => {
    const angle = availableNumber(result.preview_angles[key])
    return <li key={key}>{measurements[key]} · {angle === undefined ? 'Unavailable' : `${angle.toFixed(1)}° (unverified)`}</li>
  })}</ul>
}
