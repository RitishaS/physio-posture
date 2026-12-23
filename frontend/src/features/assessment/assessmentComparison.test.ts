import { expect, it } from 'vitest'
import type { SavedStandingAssessment, StandingObservation } from '../auth/clinicalApi'
import type { AssessmentStep } from '../self-assessment/selfAssessment'
import { compareAssessments } from './assessmentComparison'
import type { SavedAssessment } from './clinicalWorkspace'
import { initialExecutionResults, type PreviewAngles } from './executionState'

function step(assessment_id: string, sequence: number): AssessmentStep {
  return { assessment_id, sequence, duration_seconds: 5, flexibility_type: null }
}

function full(steps: AssessmentStep[], angles: (PreviewAngles | null)[]): Extract<SavedAssessment, { kind: 'full' }> {
  const date = '2026-12-16T09:00:00Z'
  return { kind: 'full', data: {
    id: 'execution', patient_id: 'patient-1', category: 'static-posture', status: 'completed', revision: 1,
    config_revision: 1, created_at: date, updated_at: date, finalized: true, reviewed_by: 'clinician', steps,
    results: initialExecutionResults(steps).map((result, index) => ({
      ...result, status: angles[index] === null ? 'skipped' : 'completed',
      preview_angles: angles[index] ?? { trunk: 99 },
    })),
  } }
}

const provenance: StandingObservation['provenance'] = { source: 'browser', method: 'alignment', method_version: 'v1' }

function observed(observation_id: string, value: number): StandingObservation {
  return { observation_id, side: 'none', provenance, quality: 'available', value, unit: 'deg',
    label: null, unavailable_reason: null }
}

function standing(observations: StandingObservation[]): Extract<SavedAssessment, { kind: 'standing' }> {
  const rules: SavedStandingAssessment['protocol_definition']['observations'] = ['A01', 'A02', 'A03', 'L01']
    .map(observation_id => ({ observation_id, side: 'none', unit: 'deg', provenance, labels: null }))
  rules.push({ observation_id: 'A04', side: 'none', unit: null, provenance, labels: ['level'] })
  return { kind: 'standing', data: {
    assessment_id: 'standing', recorded_at: '2026-12-16T09:00:00Z', revision: 1, reviewed_by: null, finalized: false,
    view: 'anterior', side: 'none', protocol_version: 'v1', protocol_definition: { observations: rules }, observations,
  } }
}

it('matches the same Full Assessment pose and occurrence even when steps are reordered', () => {
  const previous = full([step('posture-left', 1), step('posture-right', 2), step('posture-left', 3)],
    [{ trunk: 0 }, { trunk: 10 }, { trunk: 3 }])
  const current = full([step('posture-right', 1), step('posture-left', 2), step('posture-left', 3), step('chair', 4)],
    [{ trunk: 12 }, { trunk: 5 }, null, { trunk: 99 }])
  const rows = compareAssessments(previous, current)
  expect(rows.map(({ previous, current, unit }) => [previous, current, unit])).toEqual([
    [0, 5, '°'], [10, 12, '°'], [3, undefined, '°'],
  ])
  expect(rows[0].label).toContain('Step 2')
  expect(compareAssessments(previous, { ...current, data: { ...current.data, patient_id: 'other-patient' } })).toEqual([])
})

it('shows missing or unsupported Full Assessment readings without turning them into zero', () => {
  const previous = full([step('posture-anterior', 1)], [{ shoulder: 12 }])
  const current = full([step('posture-anterior', 1)], [{ trunk: 0, shoulder: Number.NaN }])
  expect(compareAssessments(previous, current).map(({ previous, current }) => [previous, current]))
    .toEqual([[12, undefined], [undefined, undefined], [undefined, 0]])
  expect(compareAssessments(full([step('chair', 1)], [{}]), full([step('chair', 1)], [{}]))).toEqual([])
})

it('compares only numeric Standing readings with matching protocol, view, units and provenance', () => {
  const previous = standing([
    observed('A01', 0), { ...observed('A02', 9), unit: 'rad' },
    { ...observed('A03', 8), provenance: { ...provenance, method_version: 'v2' } },
  ])
  const current = standing([observed('A01', 10), {
    ...observed('A02', 0), value: null, unit: null, quality: 'unavailable', unavailable_reason: 'not-recorded',
  }])
  expect(compareAssessments(previous, current).map(({ label, previous, current }) => [label, previous, current]))
    .toEqual([['A01', 0, 10], ['A02', undefined, undefined], ['A03', undefined, undefined]])
  expect(compareAssessments(previous, { ...current, data: { ...current.data, protocol_version: 'v2' } })).toEqual([])
  expect(compareAssessments(previous, { ...current, data: { ...current.data, view: 'lateral', side: 'right' } })).toEqual([])
})

import { standingSnapshot } from './standingPersistence'

function measured(value: number) {
  const saved = full([step('posture-left', 1)], [{}])
  const s = standingSnapshot(saved.data.id, 1, 0, 'left-lateral', 100, [], [])
  Object.assign(s.measurements[0], { value, availability: 'available', unavailable_reason: null })
  saved.data.results[0].standing_measurements = s
  return saved
}

it.each([[179, -179, true], [90, -90, true], [0, -2, false]] as const)(
  'guards ambiguous changes from %s to %s', (a, b, ambiguous) => {
    expect(compareAssessments(measured(a), measured(b)).find(row => row.experimental))
      .toMatchObject({ previous: a, current: b, ambiguous })
  })

it.each(['definition_version', 'capture_policy_version', 'view', 'method', 'side'])('requires matching %s', key => {
  const current = measured(2)
  const s = current.data.results[0].standing_measurements!
  Object.assign(key in s ? s : s.measurements[0], { [key]: 'other' })
  expect(compareAssessments(measured(1), current).some(row => row.experimental &&
    row.previous !== undefined && row.current !== undefined)).toBe(false)
})

it('keeps repeated occurrences separate when the first was never recorded', () => {
  const earlier = measured(3)
  const later = measured(7)
  const second = structuredClone(later.data.results[0])
  second.sequence = 2
  second.standing_measurements!.sequence = 2
  later.data.results.push(second)
  later.data.steps.push(step('posture-left', 2))
  delete later.data.results[0].standing_measurements
  const rows = compareAssessments(earlier, later).filter(row => row.experimental)
  expect(rows.some(row => row.previous !== undefined && row.current !== undefined)).toBe(false)
  expect(rows.some(row => row.previous === 3)).toBe(true)
  expect(rows.some(row => row.current === 7)).toBe(true)
})
