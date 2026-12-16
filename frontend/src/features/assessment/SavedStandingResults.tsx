import type { SavedStandingAssessment, StandingObservation } from '../auth/clinicalApi'
import { availableNumber, standingObservationKey, standingObservationLabel, standingObservationRules } from './assessmentComparison'

export default function SavedStandingResults({ assessment }: { assessment: SavedStandingAssessment }) {
  const observations = new Map(assessment.observations.map(result => [standingObservationKey(result), result]))
  const items = new Map(standingObservationRules(assessment).map(rule => [standingObservationKey(rule), rule]))
  // Keep saved observations visible even if a legacy record has no matching protocol rule.
  for (const [key, result] of observations) {
    if (!items.has(key)) items.set(key, { ...result, labels: null })
  }
  return <section className="patient-panel" aria-label="Saved assessment results">
    <h2>Assessment results</h2>
    <dl>
      <div><dt>Protocol version</dt><dd>{assessment.protocol_version}</dd></div>
      <div><dt>Revision</dt><dd>{assessment.revision}</dd></div>
      <div><dt>View</dt><dd>{assessment.view}{assessment.side !== 'none' && ` (${assessment.side})`}</dd></div>
    </dl>
    <h3>Observations</h3>
    <dl>{[...items].map(([key, item]) => {
      const result = observations.get(key)
      return <div key={key}><dt>{standingObservationLabel(item)}</dt><dd>{observationValue(result)}</dd></div>
    })}</dl>
  </section>
}

function observationValue(result: StandingObservation | undefined) {
  if (!result) return 'Unavailable · Not recorded'
  if (result.quality === 'unavailable') {
    return result.unavailable_reason ? `Unavailable · ${result.unavailable_reason}` : 'Unavailable'
  }
  const value = availableNumber(result.value)
  return value === undefined || !result.unit ? result.label ?? 'Unavailable' : `${value} ${result.unit}`
}
