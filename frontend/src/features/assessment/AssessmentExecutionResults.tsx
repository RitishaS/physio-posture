import StandingSavedMeasurements from './StandingSavedMeasurements'
import { assessmentNames, staticPosture } from '../self-assessment/selfAssessment'
import { measurements, standing } from './assessmentConfig'
import { availableNumber } from './assessmentComparison'
import type { AssessmentExecution } from './executionState'
import { cervicalAvailability, isCervical, executionView, unavailableReasons } from './executionState'

export default function AssessmentExecutionResults({ execution }: { execution: AssessmentExecution }) {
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
            : <div><dt>Image-plane preview angles</dt><dd>{savedAngles(result)}</dd></div>}
          <div><dt>Physiotherapist observation</dt><dd>{result.observation || 'Not recorded'}</dd></div>
        </dl>
        <StandingSavedMeasurements result={result} />
      </li>)}</ol>}
  </section>
}

function savedAngles(result: AssessmentExecution['results'][number]) {
  const view = executionView(result.assessment_id)
  if (!view) return 'Unavailable'
  return <ul className="execution-measurements">{standing.options[view].map(key => {
    const angle = availableNumber(result.preview_angles[key])
    return <li key={key}>{measurements[key]} · {angle === undefined ? 'Unavailable' : `${angle.toFixed(1)}° (unverified)`}</li>
  })}</ul>
}
