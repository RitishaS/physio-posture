import { expect, it } from 'vitest'
import { staticPosture } from '../self-assessment/selfAssessment'
import { isCervical, elapsedAt, executionProgress, executionView, initialExecutionResults, readPreviewAngles } from './executionState'

it('keeps all six Sitting steps free of Standing angles in a mixed plan', () => {
  const sitting = staticPosture.groups.find(group => group.name === 'Sitting Posture')!
  const ids = sitting.assessments.map(item => item.id)
  expect(ids).toEqual(['flexion', 'extension', 'rotation-right', 'rotation-left',
    'lateral-flexion-right', 'lateral-flexion-left'].map(name => 'sitting-cervical-' + name))
  const plan = ['posture-anterior', ...ids, 'cobra'].map((assessment_id, index) => ({
    assessment_id, sequence: index + 1, duration_seconds: index + 3, flexibility_type: 'cervical-flexibility',
  }))
  const results = initialExecutionResults(plan)
  expect(results.filter(row => isCervical(row.assessment_id))).toHaveLength(6)
  for (const step of plan.slice(1, -1)) {
    expect(executionView(step.assessment_id)).toBeUndefined()
    expect(results[step.sequence - 1]).toMatchObject({ ...step, result_valid: false, preview_angles: {} })
  }
})

const steps = [
  { assessment_id: 'cobra', sequence: 1, duration_seconds: 30, flexibility_type: 'back-strength' },
  { assessment_id: 'posture-left', sequence: 2, duration_seconds: 12, flexibility_type: null },
]

it('preserves the configured order and duration while initializing results as unavailable', () => {
  const results = initialExecutionResults(steps)
  expect(results.map(({ assessment_id, sequence, duration_seconds }) =>
    [assessment_id, sequence, duration_seconds])).toEqual([
    ['cobra', 1, 30], ['posture-left', 2, 12],
  ])
  expect(results.every(result =>
    result.status === 'pending' && !result.result_valid && result.quality_status === 'unverified')).toBe(true)
})

it('reports completed, skipped, and remaining steps independently', () => {
  const [first, second] = initialExecutionResults(steps)
  expect(executionProgress([
    { ...first, status: 'completed' },
    { ...second, status: 'skipped' },
    ...initialExecutionResults([steps[0]]),
  ])).toEqual({ completed: 1, skipped: 1, remaining: 1, total: 3 })
})

it('accumulates active hold time once across pauses and caps it at the configured duration', () => {
  const beforePause = elapsedAt(0, 1000, 4250, 8)
  expect(beforePause).toBe(3.25)
  expect(elapsedAt(beforePause, 6200, 7200, 8)).toBe(4.25)
  expect(elapsedAt(beforePause, 6200, 18000, 8)).toBe(8)
})

it('maps the four configured posture views and leaves asana camera angles unspecified', () => {
  expect(['anterior', 'posterior', 'left', 'right'].map(view => executionView('posture-' + view)))
    .toEqual(['front', 'back', 'left', 'right'])
  expect(executionView('cobra')).toBeUndefined()
})

it('reports only technically available geometry for the selected view', () => {
  const point = (x: number, y: number) => ({ x, y, z: 0, visibility: 1 })
  const landmarks = Array.from({ length: 33 }, () => point(.5, .5))
  landmarks[11] = point(.3, .3)
  landmarks[12] = point(.6, .35)
  landmarks[23] = point(.35, .65)
  landmarks[24] = point(.65, .65)
  const sample = { landmarks, worldLandmarks: undefined }
  const front = readPreviewAngles('front', sample, 320, 240)
  expect(front).toMatchObject({ shoulder: expect.any(Number), hip: 0, trunk: expect.any(Number) })
  expect(readPreviewAngles('left', sample, 320, 240)).toEqual({ trunk: front.trunk })
  landmarks[11].visibility = .1
  expect(readPreviewAngles('front', sample, 320, 240)).toEqual({ hip: 0 })
  expect(readPreviewAngles('left', sample, 320, 240)).toEqual({})
  expect(readPreviewAngles(undefined, sample, 320, 240)).toEqual({})
})

it('leaves historical and pending steps without fabricated measurements', () => {
  const results = initialExecutionResults(steps)
  const legacy = { ...results[1], status: 'completed', preview_angles: { trunk: 0 } }
  expect(JSON.parse(JSON.stringify(legacy))).not.toHaveProperty('standing_measurements')
  expect(legacy.preview_angles.trunk).toBe(0)
  expect(results.every(row => !row.standing_measurements)).toBe(true)
})
