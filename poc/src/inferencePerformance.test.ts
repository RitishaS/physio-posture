import { describe, expect, it } from 'vitest'
import { createInferencePerformance, inferenceWindowSize } from '../../shared/pose/inferencePerformance'

describe('Inference performance', () => {
  it('calculates arithmetic mean, even median and nearest-rank P95', () => {
    const stats = createInferencePerformance()
    for (let i = 20; i > 0; i--) stats.recordCompleted(i)
    expect(stats.summarize()).toEqual({
      completedCount: 20, sampleCount: 20, meanMs: 10.5, medianMs: 10.5, p95Ms: 19,
    })
  })

  it('uses the middle observation for an odd median', () => {
    const stats = createInferencePerformance()
    for (const duration of [8, 1, 3]) stats.recordCompleted(duration)
    expect(stats.summarize()).toEqual({
      completedCount: 3, sampleCount: 3, meanMs: 4, medianMs: 3, p95Ms: 8,
    })
  })

  it('has no statistics without valid durations and counts completed calls separately', () => {
    const stats = createInferencePerformance()
    expect(stats.summarize()).toBeUndefined()
    for (const invalid of [-1, NaN, Infinity, -Infinity]) stats.recordCompleted(invalid)
    expect(stats.summarize()).toBeUndefined()
    stats.recordCompleted(0)
    expect(stats.summarize()).toEqual({
      completedCount: 5, sampleCount: 1, meanMs: 0, medianMs: 0, p95Ms: 0,
    })
  })

  it('retains only the most recent 120 valid durations and resets the whole run', () => {
    const stats = createInferencePerformance()
    for (let i = 1; i <= 130; i++) stats.recordCompleted(i)
    stats.recordCompleted(NaN)
    expect(inferenceWindowSize).toBe(120)
    expect(stats.summarize()).toEqual({
      completedCount: 131, sampleCount: 120, meanMs: 70.5, medianMs: 70.5, p95Ms: 124,
    })
    stats.reset()
    expect(stats.summarize()).toBeUndefined()
    stats.recordCompleted(9)
    expect(stats.summarize()).toEqual({
      completedCount: 1, sampleCount: 1, meanMs: 9, medianMs: 9, p95Ms: 9,
    })
  })
})
