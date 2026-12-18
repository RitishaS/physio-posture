import { executionView, type AssessmentStepResult } from './executionState'
import { channelLabel, decimal, savedReading } from './standingMeasurementPresentation'

export default function StandingSavedMeasurements({ result }: { result: AssessmentStepResult }) {
  if (!executionView(result.assessment_id)) return null
  const snapshot = result.standing_measurements
  if (!snapshot) return <p>Experimental Standing measurements not recorded.</p>
  return <section className="standing-saved" aria-label="Saved experimental Standing measurements">
    <strong>Experimental Standing · {snapshot.view} · clinically unvalidated</strong>
    <p>Image-plane geometric proxies · median over the final eligible hold window (up to 2 seconds)</p>
    <ul>{snapshot.measurements.map(row => {
      const q = row.quality
      return <li key={row.observation_id + row.side}>
        <span>{channelLabel(snapshot.view, row)}</span>
        <strong>{savedReading(row)}</strong>
        <small>{q.valid_samples}/{q.total_samples} valid samples · span {decimal(q.sample_span_ms)} ms
          {q.last_sample_age_ms !== null && ' · last sample ' + decimal(q.last_sample_age_ms) + ' ms before end'}
          {q.median_absolute_deviation !== null && ' · MAD ' + decimal(q.median_absolute_deviation) + '°'}
        </small>
      </li>
    })}</ul>
    <small>{snapshot.definition_version} · {snapshot.capture_policy_version} · attempt {snapshot.attempt}</small>
  </section>
}
