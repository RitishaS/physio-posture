import { describe, expect, it } from 'vitest'
import {
  calculateAngle2D,
  calculateImageAngle2D,
  calculateWorldAngle3D,
  jointAngleLandmarkIndices,
} from '../../shared/pose/jointAngles'
import type { AngleResult } from '../../shared/pose/jointAngles'

const origin2D = { x: 0, y: 0 }
const origin3D = { ...origin2D, z: 0 }
const xAxis2D = { x: 1, y: 0 }
const xAxis3D = { ...xAxis2D, z: 0 }

function expectAngle(result: AngleResult, expected: number) {
  expect(result.status).toBe('available')
  if (result.status === 'available') {
    expect(result.degrees).toBeGreaterThanOrEqual(0)
    expect(result.degrees).toBeLessThanOrEqual(180)
    expect(result.degrees).toBeCloseTo(expected, 5)
  }
}

describe('Unsigned geometric angles', () => {
  it.each([0, 30, 45, 60, 90, 120, 135, 180])('calculates a %i degree angle in 2D and 3D', (degrees) => {
    const radians = degrees * Math.PI / 180
    const x = Math.cos(radians)
    const offset = Math.sin(radians)
    expectAngle(calculateAngle2D(xAxis2D, origin2D, { x, y: offset }), degrees)
    expectAngle(calculateWorldAngle3D(xAxis3D, origin3D, {
      x, y: offset * 0.6, z: offset * 0.8,
    }), degrees)
  })

  it('is invariant under translation, rotation and uniform scaling in 2D', () => {
    const a = { x: 3, y: 1 }
    const b = { x: 1, y: 1 }
    const c = { x: 2, y: 2 }
    const translate = ({ x, y }: typeof a) => ({ x: x + 12, y: y - 5 })
    const rotate = ({ x, y }: typeof a) => ({ x: -y, y: x })
    const scale = ({ x, y }: typeof a) => ({ x: x * 0.01, y: y * 0.01 })

    for (const transform of [translate, rotate, scale]) {
      expectAngle(calculateAngle2D(transform(a), transform(b), transform(c)), 45)
    }
  })

  it('is invariant under translation, rotation and uniform scaling in 3D', () => {
    const a = { x: 1, y: 0, z: 0 }
    const b = origin3D
    const c = { x: 1, y: 0, z: 1 }
    const translate = ({ x, y, z }: typeof a) => ({ x: x + 9, y: y + 3, z: z - 2 })
    const rotate = ({ x, y, z }: typeof a) => ({ x: z, y, z: -x })
    const scale = ({ x, y, z }: typeof a) => ({ x: x * 500, y: y * 500, z: z * 500 })

    for (const transform of [translate, rotate, scale]) {
      expectAngle(calculateWorldAngle3D(transform(a), transform(b), transform(c)), 45)
    }
  })

  it('corrects normalized 2D points for both axes using intrinsic image dimensions', () => {
    const a = { x: 0.75, y: 0.25, z: NaN }
    const b = { x: 0.25, y: 0.25, z: NaN }
    const c = { x: 0.75, y: 0.75, z: NaN }
    expectAngle(calculateImageAngle2D(a, b, c, 800, 800), 45)
    expectAngle(calculateImageAngle2D(a, b, c, 1600, 800), 26.565051177)
    expectAngle(calculateImageAngle2D(a, b, c, 800, 1600), 63.434948823)
  })

  it('uses depth in 3D and never falls back to the image plane', () => {
    const a = { x: 1, y: 0, z: 1 }
    const c = { x: 1, y: 0, z: -1 }
    expectAngle(calculateAngle2D(a, origin2D, c), 0)
    expectAngle(calculateWorldAngle3D(a, origin3D, c), 90)
    expect(calculateWorldAngle3D({ x: 1, y: 0 } as typeof a, origin3D, c)).toEqual({
      status: 'unavailable', reason: 'non-finite-coordinate',
    })
  })

  it('clamps roundoff at both cosine boundaries', () => {
    const a = { x: 1, y: 1, z: 1 }
    const c = { x: -1, y: -1, z: -1 }
    expectAngle(calculateWorldAngle3D(a, origin3D, a), 0)
    expectAngle(calculateWorldAngle3D(a, origin3D, c), 180)
  })

  it('returns explicit unavailable results for missing landmarks', () => {
    const unavailable = { status: 'unavailable', reason: 'missing-landmark' }
    expect(calculateAngle2D(undefined, origin2D, xAxis2D)).toEqual(unavailable)
    expect(calculateImageAngle2D(xAxis2D, null, xAxis2D, 640, 480)).toEqual(unavailable)
    expect(calculateWorldAngle3D(xAxis3D, origin3D, undefined)).toEqual(unavailable)
  })

  it('rejects non-finite coordinates and intermediate calculations', () => {
    expect(calculateAngle2D({ x: NaN, y: 0 }, origin2D, xAxis2D)).toEqual({
      status: 'unavailable', reason: 'non-finite-coordinate',
    })
    expect(calculateImageAngle2D({ x: 1, y: Infinity }, origin2D, xAxis2D, 640, 480)).toEqual({
      status: 'unavailable', reason: 'non-finite-coordinate',
    })
    expect(calculateWorldAngle3D(xAxis3D, origin3D, { x: 0, y: 0, z: Infinity })).toEqual({
      status: 'unavailable', reason: 'non-finite-coordinate',
    })
    expect(calculateAngle2D({ x: -Number.MAX_VALUE, y: 0 }, { x: Number.MAX_VALUE, y: 0 }, xAxis2D)).toEqual({
      status: 'unavailable', reason: 'non-finite-calculation',
    })
    expect(calculateImageAngle2D({ x: 2, y: 0 }, origin2D, xAxis2D, Number.MAX_VALUE, 1)).toEqual({
      status: 'unavailable', reason: 'non-finite-calculation',
    })
  })

  it('normalizes large finite vectors without overflowing the dot product', () => {
    expectAngle(calculateWorldAngle3D({ x: 1e250, y: 0, z: 0 }, origin3D, {
      x: 1e250, y: 0, z: 1e250,
    }), 45)
  })

  it('rejects zero-length or near-zero-length segments in either vector', () => {
    const unavailable = { status: 'unavailable', reason: 'degenerate-vector' }
    expect(calculateAngle2D(origin2D, origin2D, xAxis2D)).toEqual(unavailable)
    expect(calculateAngle2D(xAxis2D, origin2D, { x: 0, y: 1e-13 })).toEqual(unavailable)
    expect(calculateImageAngle2D({ x: 1e-16, y: 0 }, origin2D, xAxis2D, 640, 480)).toEqual(unavailable)
    expect(calculateWorldAngle3D({ x: 0, y: 0, z: 1e-13 }, origin3D, xAxis3D)).toEqual(unavailable)
  })

  it.each([0, -1, Infinity, -Infinity, NaN])('rejects %s as either image dimension', (dimension) => {
    const unavailable = { status: 'unavailable', reason: 'invalid-image-dimensions' }
    expect(calculateImageAngle2D(xAxis2D, origin2D, xAxis2D, dimension, 480)).toEqual(unavailable)
    expect(calculateImageAngle2D(xAxis2D, origin2D, xAxis2D, 640, dimension)).toEqual(unavailable)
  })

  it('preserves frozen source landmarks and disregards visibility for the geometry', () => {
    const a = Object.freeze({ x: 1, y: 0, z: 0, visibility: 0 })
    const b = Object.freeze({ x: 0, y: 0, z: 0, visibility: 0.2 })
    const c = Object.freeze({ x: 0, y: 1, z: 1, visibility: 0.4 })
    expectAngle(calculateAngle2D(a, b, c), 90)
    expectAngle(calculateImageAngle2D(a, b, c, 640, 480), 90)
    expectAngle(calculateWorldAngle3D(a, b, c), 90)
  })

  it('uses anatomical A, B and C indices for all mapped joints', () => {
    expect(jointAngleLandmarkIndices).toEqual({
      leftShoulder: [23, 11, 13],
      rightShoulder: [24, 12, 14],
      leftKnee: [23, 25, 27],
      rightKnee: [24, 26, 28],
      leftElbow: [11, 13, 15],
      rightElbow: [12, 14, 16],
    })
  })
})
