import { describe, expect, it } from 'vitest'
import { evaluateMeasurementQuality } from '../../shared/pose/measurementQuality'

const inside = Object.freeze({ x: 0.5, y: 0.5, visibility: 0.9 })

describe('Two-landmark reference quality', () => {
  it('uses the same inclusive visibility and coordinate bounds as a joint measurement', () => {
    expect(evaluateMeasurementQuality([
      { x: 0, y: 1, visibility: 0.70 }, { x: 1, y: 0, visibility: 0.8 },
    ])).toEqual({ status: 'passed', minimumVisibility: 0.70 })
  })

  it.each([
    [undefined, 'missing-image-landmark'],
    [{ ...inside, x: undefined }, 'missing-image-coordinate'],
    [{ ...inside, y: NaN }, 'non-finite-image-coordinate'],
    [{ ...inside, x: 1.01 }, 'image-landmark-out-of-frame'],
    [{ ...inside, visibility: undefined }, 'missing-visibility'],
    [{ ...inside, visibility: Infinity }, 'non-finite-visibility'],
    [{ ...inside, visibility: 1.01 }, 'visibility-out-of-range'],
    [{ ...inside, visibility: 0.69 }, 'visibility-below-threshold'],
  ] as const)('rejects invalid landmark %j in either position', (invalid, reason) => {
    expect(evaluateMeasurementQuality([inside, invalid])).toMatchObject({ status: 'failed', reason })
    expect(evaluateMeasurementQuality([invalid, inside])).toMatchObject({ status: 'failed', reason })
  })
})

describe('Per-joint landmark quality', () => {
  it('uses the minimum of all three visibility values and accepts the inclusive threshold and image boundaries', () => {
    const landmarks = Object.freeze([
      Object.freeze({ x: 0, y: 1, visibility: 0.8 }),
      inside,
      Object.freeze({ x: 1, y: 0, visibility: 0.70 }),
    ] as const)
    expect(evaluateMeasurementQuality(landmarks)).toEqual({ status: 'passed', minimumVisibility: 0.70 })
    expect(evaluateMeasurementQuality(landmarks, 0.71)).toEqual({
      status: 'failed', reason: 'visibility-below-threshold', minimumVisibility: 0.70,
    })
    expect(landmarks[0]).toEqual({ x: 0, y: 1, visibility: 0.8 })
  })

  it('rejects a below-threshold value at any of the three indices', () => {
    const lower = { ...inside, visibility: 0.69 }
    for (const landmarks of [[lower, inside, inside], [inside, lower, inside], [inside, inside, lower]] as const) {
      expect(evaluateMeasurementQuality(landmarks)).toEqual({
        status: 'failed', reason: 'visibility-below-threshold', minimumVisibility: 0.69,
      })
    }
  })

  it.each([
    [undefined, 'missing-visibility'],
    [NaN, 'non-finite-visibility'],
    [Infinity, 'non-finite-visibility'],
    [-Infinity, 'non-finite-visibility'],
    [-0.1, 'visibility-out-of-range'],
    [1.01, 'visibility-out-of-range'],
  ] as const)('omits the diagnostic for visibility %s', (visibility, reason) => {
    expect(evaluateMeasurementQuality([inside, { ...inside, visibility }, inside])).toEqual({
      status: 'failed', reason, minimumVisibility: undefined,
    })
  })

  it.each([-0.1, 1.1, NaN, Infinity, -Infinity])('explicitly rejects threshold configuration %s', (threshold) => {
    expect(evaluateMeasurementQuality([inside, inside, inside], threshold)).toEqual({
      status: 'failed', reason: 'invalid-visibility-threshold', minimumVisibility: 0.9,
    })
  })

  it.each([
    [undefined, 'missing-image-landmark', undefined],
    [{ y: 0.5, visibility: 0.8 }, 'missing-image-coordinate', 0.8],
    [{ ...inside, x: NaN }, 'non-finite-image-coordinate', 0.9],
    [{ ...inside, y: Infinity }, 'non-finite-image-coordinate', 0.9],
    [{ ...inside, x: -0.01 }, 'image-landmark-out-of-frame', 0.9],
    [{ ...inside, y: 1.01 }, 'image-landmark-out-of-frame', 0.9],
  ] as const)('rejects invalid landmark %j and preserves a valid diagnostic', (landmark, reason, minimumVisibility) => {
    expect(evaluateMeasurementQuality([inside, landmark, inside])).toEqual({
      status: 'failed', reason, minimumVisibility,
    })
  })

  it('reports the same reason when the order of multiple invalid inputs changes', () => {
    const outside = { ...inside, x: -1 }
    const absent = { ...inside, visibility: undefined }
    for (const landmarks of [[inside, outside, absent], [absent, inside, outside]] as const) {
      expect(evaluateMeasurementQuality(landmarks)).toEqual({
        status: 'failed', reason: 'image-landmark-out-of-frame', minimumVisibility: undefined,
      })
    }
  })
})
