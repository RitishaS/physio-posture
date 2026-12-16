import { describe, expect, it } from 'vitest'
import { getPostureLandmarks, measurePostureDeviations } from '../../shared/pose/postureDeviation'

function point(x: number, y: number, visibility = 0.70) {
  return { x, y, visibility }
}

function pose() {
  const landmarks: (ReturnType<typeof point> | undefined)[] = []
  landmarks[11] = point(0.25, 0.25)
  landmarks[12] = point(0.75, 0.25)
  landmarks[23] = point(0.25, 0.75)
  landmarks[24] = point(0.75, 0.75)
  return landmarks
}

function measure(landmarks = pose(), width = 640, height = 320) {
  return measurePostureDeviations(getPostureLandmarks(landmarks), width, height)
}

describe('Experimental posture deviation geometry', () => {
  it('preserves valid horizontal and vertical zeroes and returns the segment anchors', () => {
    const { shoulder, hip, trunk } = measure()
    expect(shoulder).toMatchObject({ degrees: 0, axis: 'horizontal', anchor: { x: 0.5, y: 0.25 } })
    expect(hip).toMatchObject({ degrees: 0, axis: 'horizontal', anchor: { x: 0.5, y: 0.75 } })
    expect(trunk).toEqual({
      degrees: 0, axis: 'vertical', start: { x: 0.5, y: 0.75 },
      anchor: { x: 0.5, y: 0.75 }, end: { x: 0.5, y: 0.25 },
    })
  })

  it.each([1, -1])('converts signed tilt direction %i to a pixel-aspect-correct unsigned angle', (direction) => {
    const landmarks = pose()
    landmarks[11] = point(0.375, 0.25 - direction * 0.25)
    landmarks[12] = point(0.625, 0.25 + direction * 0.25)
    landmarks[23] = point(0.125, 0.75 + direction * 0.125)
    landmarks[24] = point(0.375, 0.75 - direction * 0.125)
    const result = measure(landmarks)
    expect(result.shoulder?.degrees).toBeCloseTo(45)
    expect(result.hip?.degrees).toBeCloseTo(26.565)
    expect(result.trunk?.degrees).toBeCloseTo(45)
    const mirrored = landmarks.map((p) => p && { ...p, x: 1 - p.x })
    expect(measure(mirrored).shoulder?.degrees).toBeCloseTo(45)
    expect(measure(mirrored).hip?.degrees).toBeCloseTo(26.565)
    expect(measure(mirrored).trunk?.degrees).toBeCloseTo(45)
    expect(measure(landmarks, 320, 320).shoulder?.degrees).toBeCloseTo(63.435)
  })

  it('measures perpendicular segments as 90° in either axis', () => {
    const landmarks = pose()
    landmarks[11] = point(0.25, 0.25)
    landmarks[12] = point(0.25, 0.75)
    landmarks[23] = point(0.75, 0.75)
    landmarks[24] = point(0.75, 0.25)
    expect(Object.values(measure(landmarks)).map((value) => value?.degrees)).toEqual([90, 90, 90])
  })

  it.each([undefined, point(0.25, 0.25, 0.69), point(NaN, 0.25), point(0.25, 1.01), point(0.25, 0.25, Infinity)])(
    'omits invalid input %j without suppressing the other alignment tilt',
    (invalid) => {
      const landmarks = pose()
      landmarks[11] = invalid
      expect(measure(landmarks)).toEqual({ shoulder: undefined, hip: expect.objectContaining({ degrees: 0 }), trunk: undefined })
      landmarks[11] = point(0.25, 0.25)
      landmarks[24] = invalid
      expect(measure(landmarks)).toEqual({ shoulder: expect.objectContaining({ degrees: 0 }), hip: undefined, trunk: undefined })
    },
  )

  it('omits degenerate segments independently and rejects invalid intrinsic dimensions', () => {
    const landmarks = pose()
    landmarks[12] = landmarks[11]
    expect(measure(landmarks).shoulder).toBeUndefined()
    expect(measure(landmarks).hip?.degrees).toBe(0)
    expect(measure(landmarks).trunk).toBeDefined()

    landmarks[11] = landmarks[23]
    landmarks[12] = landmarks[24]
    expect(measure(landmarks).trunk).toBeUndefined()
    expect(measure(landmarks).shoulder?.degrees).toBe(0)
    for (const [width, height] of [[0, 320], [640, -1], [Infinity, 320], [640, NaN]]) {
      expect(Object.values(measure(pose(), width, height))).toEqual([undefined, undefined, undefined])
    }
  })
})
