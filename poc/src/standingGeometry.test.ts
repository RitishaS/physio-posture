import { describe, expect, it } from 'vitest'
import {
  signedVerticalInclination, signedMidpointInclination, includedImageAngle,
  selectStandingSide, signedHorizontalInclination, signedJointDeviation, signedVerticalDifference,
  type StandingLandmark,
} from '../../shared/standing/geometry'

const square = { width: 800, height: 800 }
const point = (x: number, y: number) => ({ x, y, visibility: 1 })
const center = point(0.5, 0.5)
const top = point(0.5, 0.25)
const bottom = point(0.5, 0.75)
const degrees = (value: number) => ({ status: 'available', value, unit: 'deg' })
const pixels = (value: number) => ({ status: 'available', value, unit: 'px' })
const unavailable = (reason: string) => ({ status: 'unavailable', reason })

describe('Standing segment and included angles in intrinsic pixels', () => {
  it.each([
    [0.5, 0.25, 0], [0.625, 0.25, 45], [0.375, 0.25, -45],
    [0.75, 0.5, 90], [0.25, 0.5, -90], [0.5, 0.75, 180],
    [0.625, 0.75, 135], [0.375, 0.75, -135],
  ])('inclination towards (%s, %s) is %s degrees', (x, y, angle) => {
    expect(signedVerticalInclination({ width: 800, height: 400 }, center, point(x, y))).toEqual(degrees(angle))
  })

  it('rejects zero spans and coincident midpoints', () => {
    expect(signedVerticalInclination(square, center, center)).toEqual(unavailable('degenerate-vector'))
    expect(signedMidpointInclination(square, [top, top], [center, bottom])).toEqual(unavailable('degenerate-vector'))
    expect(signedMidpointInclination(square, [top, bottom], [bottom, top])).toEqual(unavailable('degenerate-vector'))
  })

  it('uses an unsigned included angle at the middle landmark', () => {
    for (const x of [0.375, 0.625]) {
      const angle = includedImageAngle({ width: 800, height: 400 }, top, center, point(x, 0.75))
      expect(angle.status === 'available' && angle.value).toBeCloseTo(135)
    }
    expect(includedImageAngle(square, top, center, bottom)).toEqual(degrees(180))
    expect(includedImageAngle(square, top, center, top)).toEqual(degrees(0))
    expect(includedImageAngle(square, center, center, top)).toEqual(unavailable('degenerate-vector'))
    expect(includedImageAngle(square, top, center, center)).toEqual(unavailable('degenerate-vector'))
  })
})

describe('ordered image-plane measurements', () => {
  it.each([
    [0.75, 0.5, 0, 0],
    [0.25, 0.5, 0, 0],
    [0.75, 0.75, 45, 200],
    [0.25, 0.75, 45, 200],
    [0.75, 0.25, -45, -200],
    [0.5, 0.75, 90, 200],
    [0.5, 0.25, -90, -200],
  ])('measures B at (%s, %s) relative to A', (x, y, angle, difference) => {
    const b = point(x, y)
    expect(signedHorizontalInclination(square, center, b)).toEqual(degrees(angle))
    expect(signedVerticalDifference(square, center, b)).toEqual(pixels(difference))
    expect(signedHorizontalInclination(square, b, center)).toEqual(degrees(0 - angle))
    expect(signedVerticalDifference(square, b, center)).toEqual(pixels(0 - difference))
  })

  it.each([
    [800, 400, 0.125, 0.25, 100],
    [400, 800, 0.25, 0.125, 100],
    [1600, 800, 0.125, 0.25, 200],
  ])('uses intrinsic dimensions %s x %s', (width, height, dx, dy, offset) => {
    const frame = { width, height }
    const end = point(center.x + dx, center.y + dy)
    expect(signedHorizontalInclination(frame, center, end)).toEqual(degrees(45))
    expect(signedVerticalDifference(frame, center, end)).toEqual(pixels(offset))
    expect(signedJointDeviation(frame, top, center, end)).toEqual(degrees(-45))
  })
})

describe('turn at the middle point', () => {
  it.each([
    [0.5, 0.75, 0],
    [0.25, 0.75, 45],
    [0.75, 0.75, -45],
    [0.25, 0.5, 90],
    [0.75, 0.5, -90],
    [0.25, 0.25, 135],
    [0.75, 0.25, -135],
  ])('turns toward (%s, %s) by %s degrees', (x, y, angle) => {
    const end = point(x, y)
    expect(signedJointDeviation(square, top, center, end)).toEqual(degrees(angle))
    expect(signedJointDeviation(square, end, center, top)).toEqual(degrees(0 - angle))
  })

  it('rejects reversals even with unequal segment lengths', () => {
    expect(signedJointDeviation(square, top, center, top)).toEqual(unavailable('ambiguous-reversal'))
    expect(signedJointDeviation(square, top, center, point(0.5, 0))).toEqual(unavailable('ambiguous-reversal'))
  })
})

describe('anatomical selection', () => {
  it('preserves anatomical indices even when screen order reverses', () => {
    const original = Array.from({ length: 33 }, (_, i) => point(i / 32, i / 32))
    const reflected = original.map(p => point(1 - p.x, p.y))
    for (const pose of [original, reflected]) {
      const left = selectStandingSide(pose, 'left')
      const right = selectStandingSide(pose, 'right')
      expect(Object.values(left)).toEqual([2, 7, 11, 23, 25, 27, 29, 31].map(i => pose[i]))
      expect(Object.values(right)).toEqual([5, 8, 12, 24, 26, 28, 30, 32].map(i => pose[i]))
      expect(signedHorizontalInclination(square, left.shoulder, right.shoulder)).toEqual(degrees(45))
    }
  })

  it.each(['left', 'right'] as const)('needs only the selected %s lateral landmarks', side => {
    const pose: StandingLandmark[] = []
    const index = side === 'left' ? 23 : 24
    pose[index] = top
    pose[index + 2] = center
    pose[index + 4] = point(0.25, 0.75)
    const { hip, knee, ankle } = selectStandingSide(pose, side)
    expect(signedJointDeviation(square, hip, knee, ankle)).toEqual(degrees(45))
  })

  it('isolates bilateral failures and keeps raw turns independent of display mirroring', () => {
    const pose: StandingLandmark[] = []
    pose[23] = pose[24] = top
    pose[25] = pose[26] = center
    pose[27] = point(0.25, 0.75)
    pose[28] = point(0.75, 0.75)
    const measure = (side: 'left' | 'right') => {
      const { hip, knee, ankle } = selectStandingSide(pose, side)
      return signedJointDeviation(square, hip, knee, ankle)
    }
    expect(measure('left')).toEqual(degrees(45))
    expect(measure('right')).toEqual(degrees(-45))
    const display = { width: 800, height: 800, mirrored: true }
    expect(signedJointDeviation(display, pose[23], pose[25], pose[27])).toEqual(degrees(45))
    pose[25] = { ...center, visibility: 0 }
    expect(measure('left')).toEqual(unavailable('visibility-below-threshold'))
    expect(measure('right')).toEqual(degrees(-45))
  })
})

describe('unavailable geometry', () => {
  const invalid: [StandingLandmark, string][] = [
    [undefined, 'missing-image-landmark'],
    [null, 'missing-image-landmark'],
    [{ y: 0, visibility: 1 }, 'missing-image-coordinate'],
    [point(NaN, 0), 'non-finite-image-coordinate'],
    [point(0, Infinity), 'non-finite-image-coordinate'],
    [point(-0.1, 0), 'image-landmark-out-of-frame'],
    [point(0, 1.1), 'image-landmark-out-of-frame'],
    [{ x: 0, y: 1 }, 'missing-visibility'],
    [{ ...center, visibility: NaN }, 'non-finite-visibility'],
    [{ ...center, visibility: 2 }, 'visibility-out-of-range'],
    [{ ...center, visibility: 0 }, 'visibility-below-threshold'],
  ]
  it.each(invalid)('propagates quality failures for %j as %s', (bad, reason) => {
    expect(signedVerticalDifference(square, bad, center)).toEqual(unavailable(reason))
    expect(signedHorizontalInclination(square, center, bad)).toEqual(unavailable(reason))
    expect(signedJointDeviation(square, bad, center, bottom)).toEqual(unavailable(reason))
    expect(signedJointDeviation(square, top, bad, bottom)).toEqual(unavailable(reason))
    expect(signedJointDeviation(square, top, center, bad)).toEqual(unavailable(reason))
  })

  it.each([0, -1, NaN, Infinity])('rejects invalid dimension %s', n => {
    for (const frame of [{ width: n, height: 100 }, { width: 100, height: n }]) {
      expect(signedHorizontalInclination(frame, top, center)).toEqual(unavailable('invalid-image-dimensions'))
      expect(signedVerticalDifference(frame, top, center)).toEqual(unavailable('invalid-image-dimensions'))
      expect(signedJointDeviation(frame, top, center, bottom)).toEqual(unavailable('invalid-image-dimensions'))
    }
  })

  it('rejects collapsed pairs and either collapsed joint segment', () => {
    const failure = unavailable('degenerate-vector')
    expect(signedVerticalDifference(square, top, top)).toEqual(failure)
    expect(signedHorizontalInclination(square, top, top)).toEqual(failure)
    expect(signedJointDeviation(square, top, top, bottom)).toEqual(failure)
    expect(signedJointDeviation(square, top, bottom, bottom)).toEqual(failure)
  })
})
