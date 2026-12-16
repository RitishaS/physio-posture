import { measurements } from './assessmentConfig'
import type { AssessmentExecution } from './executionState'
import { unavailableReasons } from './executionState'

export default function AssessmentExecutionResults({ execution }: { execution: AssessmentExecution }) {
  return <section aria-label="Saved assessment results">
    <h2>Assessment results</h2>
    {!execution.results.length ? <p>No step results are available.</p> :
      <ol>{execution.results.map(result => <li key={result.sequence}>
        <h3>{result.sequence}. {result.assessment_id}</h3>
        <dl>
          <div><dt>Status</dt><dd>{result.status}</dd></div>
          <div><dt>Configured duration</dt><dd>{result.duration_seconds} sec</dd></div>
          <div><dt>Elapsed</dt><dd>{result.elapsed_seconds} sec</dd></div>
          <div><dt>Detection</dt><dd>{result.detected_samples} detected samples, {result.missing_samples} missing;
            {` ${result.landmark_count} maximum landmarks`}</dd></div>
          <div><dt>Result quality</dt><dd>{result.quality_status}; not clinically validated</dd></div>
          <div><dt>Availability</dt><dd>{unavailableReasons[result.unavailable_reason]}</dd></div>
          <div><dt>Image-plane preview angles</dt><dd>
            {Object.entries(result.preview_angles).length
              ? Object.entries(result.preview_angles).map(([key, value]) =>
                `${measurements[key as keyof typeof measurements]}: ${value?.toFixed(1)}° (unverified)`).join('; ')
              : 'Unavailable'}
          </dd></div>
          <div><dt>Physiotherapist observation</dt><dd>{result.observation || 'Not recorded'}</dd></div>
        </dl>
      </li>)}</ol>}
  </section>
}
