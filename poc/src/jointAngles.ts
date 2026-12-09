/** Unsigned geometric included angles for the POC, without clinical ROM validation. */
export interface Point2D {
  readonly x: number
  readonly y: number
}

export interface Point3D extends Point2D {
  readonly z: number
}

type OptionalPoint<T> = T | null | undefined
type Vector = readonly [number, number, number]

export type AngleResult =
  | { status: 'available'; degrees: number }
  | {
    status: 'unavailable'
    reason:
      | 'missing-landmark'
      | 'non-finite-coordinate'
      | 'invalid-image-dimensions'
      | 'degenerate-vector'
      | 'non-finite-calculation'
  }

// Tuples are [A, B, C] in anatomical order, independent of preview mirroring.
export const jointAngleLandmarkIndices = {
  leftShoulder: [23, 11, 13],
  rightShoulder: [24, 12, 14],
  leftKnee: [23, 25, 27],
  rightKnee: [24, 26, 28],
  leftElbow: [11, 13, 15],
  rightElbow: [12, 14, 16],
} as const

// Numerical tolerance in the input coordinate units (pixels for image angles,
// meters for MediaPipe world angles).
const minimumSegmentLength = 1e-12

function includedAngle(ba: Vector, bc: Vector): AngleResult {
  const lengthBA = Math.hypot(...ba)
  const lengthBC = Math.hypot(...bc)
  if (!Number.isFinite(lengthBA) || !Number.isFinite(lengthBC)) {
    return { status: 'unavailable', reason: 'non-finite-calculation' }
  }
  if (lengthBA <= minimumSegmentLength || lengthBC <= minimumSegmentLength) {
    return { status: 'unavailable', reason: 'degenerate-vector' }
  }

  // Dot the unit vectors to avoid overflow from multiplying large magnitudes.
  const cosine = (ba[0] / lengthBA) * (bc[0] / lengthBC) +
    (ba[1] / lengthBA) * (bc[1] / lengthBC) +
    (ba[2] / lengthBA) * (bc[2] / lengthBC)
  if (!Number.isFinite(cosine)) {
    return { status: 'unavailable', reason: 'non-finite-calculation' }
  }

  const degrees = Math.acos(Math.max(-1, Math.min(1, cosine))) * (180 / Math.PI)
  return { status: 'available', degrees }
}

function planeAngle(
  a: OptionalPoint<Point2D>,
  b: OptionalPoint<Point2D>,
  c: OptionalPoint<Point2D>,
  scaleX: number,
  scaleY: number,
): AngleResult {
  if (!a || !b || !c) return { status: 'unavailable', reason: 'missing-landmark' }
  if (![a.x, a.y, b.x, b.y, c.x, c.y].every(Number.isFinite)) {
    return { status: 'unavailable', reason: 'non-finite-coordinate' }
  }

  return includedAngle(
    [(a.x - b.x) * scaleX, (a.y - b.y) * scaleY, 0],
    [(c.x - b.x) * scaleX, (c.y - b.y) * scaleY, 0],
  )
}

/** Unsigned included angle ABC in a 2D plane with equal units on both axes. */
export function calculateAngle2D(
  a: OptionalPoint<Point2D>,
  b: OptionalPoint<Point2D>,
  c: OptionalPoint<Point2D>,
): AngleResult {
  return planeAngle(a, b, c, 1, 1)
}

/** Unsigned image-plane angle ABC. Width and height are the intrinsic frame dimensions. */
export function calculateImageAngle2D(
  a: OptionalPoint<Point2D>,
  b: OptionalPoint<Point2D>,
  c: OptionalPoint<Point2D>,
  width: number,
  height: number,
): AngleResult {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { status: 'unavailable', reason: 'invalid-image-dimensions' }
  }
  return planeAngle(a, b, c, width, height)
}

/**
 * Unsigned 3D included angle ABC. For MediaPipe, pass points from worldLandmarks.
 * Image landmark z values are outside this function's coordinate contract.
 * These geometric included angles have no clinical range-of-motion validation.
 */
export function calculateWorldAngle3D(
  a: OptionalPoint<Point3D>,
  b: OptionalPoint<Point3D>,
  c: OptionalPoint<Point3D>,
): AngleResult {
  if (!a || !b || !c) return { status: 'unavailable', reason: 'missing-landmark' }
  if (![a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z].every(Number.isFinite)) {
    return { status: 'unavailable', reason: 'non-finite-coordinate' }
  }

  return includedAngle(
    [a.x - b.x, a.y - b.y, a.z - b.z],
    [c.x - b.x, c.y - b.y, c.z - b.z],
  )
}
