import { calculateImageAngle2D, jointAngleLandmarkIndices, type Point2D } from '../pose/jointAngles'
import { evaluateMeasurementQuality, type MeasurementQualityFailure } from '../pose/measurementQuality'

// Always pass normalized detector coordinates before display mirroring or cropping.
// Intrinsic pixels have +x right and +y down. All signs below are provisional.
export type StandingLandmark = (Partial<Point2D> & { readonly visibility?: number }) | null | undefined
export interface FrameSize {
  readonly width: number
  readonly height: number
}

type Failure = MeasurementQualityFailure | 'invalid-image-dimensions' | 'degenerate-vector'
  | 'non-finite-calculation' | 'ambiguous-reversal'
type Unavailable = { status: 'unavailable'; reason: Failure }
export type GeometryResult<Unit extends 'deg' | 'px'> =
  | { status: 'available'; value: number; unit: Unit }
  | Unavailable

/** Select by anatomical identity for either lateral view or each leg independently. */
export function selectStandingSide(landmarks: readonly StandingLandmark[], side: 'left' | 'right') {
  const left = side === 'left'
  const [hip, knee, ankle] = left ? jointAngleLandmarkIndices.leftKnee : jointAngleLandmarkIndices.rightKnee
  return {
    eye: landmarks[left ? 2 : 5],
    ear: landmarks[left ? 7 : 8],
    shoulder: landmarks[left ? 11 : 12],
    hip: landmarks[hip],
    knee: landmarks[knee],
    ankle: landmarks[ankle],
    heel: landmarks[left ? 29 : 30],
    footIndex: landmarks[left ? 31 : 32],
  }
}

function unavailable(reason: Failure): Unavailable {
  return { status: 'unavailable', reason }
}

type Segment = { status: 'available'; x: number; y: number; length: number }

function segment(a: Point2D, b: Point2D, frame: FrameSize): Segment | Unavailable {
  const x = (b.x - a.x) * frame.width
  const y = (b.y - a.y) * frame.height
  const length = Math.hypot(x, y)
  if (!Number.isFinite(length)) return unavailable('non-finite-calculation')
  // Same numerical tolerance in intrinsic pixels as shared/pose/jointAngles.
  if (length <= 1e-12) return unavailable('degenerate-vector')
  return { status: 'available', x, y, length }
}

function validate(frame: FrameSize, ...points:
  [StandingLandmark, StandingLandmark] | [StandingLandmark, StandingLandmark, StandingLandmark]) {
  if (![frame.width, frame.height].every(n => Number.isFinite(n) && n > 0)) {
    return unavailable('invalid-image-dimensions')
  }
  const [a, b, c] = points
  const quality = evaluateMeasurementQuality(points.length === 2
    ? [a ?? undefined, b ?? undefined]
    : [a ?? undefined, b ?? undefined, c ?? undefined])
  if (quality.status === 'failed') return unavailable(quality.reason)
  // The quality check guarantees finite x and y for every supplied point.
  return { status: 'available' as const, points: points as Point2D[] }
}

function pair(frame: FrameSize, a: StandingLandmark, b: StandingLandmark) {
  const checked = validate(frame, a, b)
  if (checked.status === 'unavailable') return checked
  return segment(checked.points[0], checked.points[1], frame)
}

// From image up towards image right, (-180, 180]. Canonicalize straight down
// so signed zero in the horizontal component cannot select a different branch.
function vertical(vector: Segment | Unavailable): GeometryResult<'deg'> {
  if (vector.status === 'unavailable') return vector
  const value = Math.atan2(vector.x || 0, -vector.y) * 180 / Math.PI
  return { status: 'available', value: value === -180 ? 180 : value, unit: 'deg' }
}

export function signedVerticalInclination(frame: FrameSize, lower: StandingLandmark, upper: StandingLandmark) {
  return vertical(pair(frame, lower, upper))
}

type BilateralPair = readonly [StandingLandmark, StandingLandmark]

/** Construct neither midpoint until both complete source pairs pass quality checks. */
export function signedMidpointInclination(frame: FrameSize, lower: BilateralPair, upper: BilateralPair) {
  const base = validate(frame, ...lower)
  if (base.status === 'unavailable') return base
  const top = validate(frame, ...upper)
  if (top.status === 'unavailable') return top
  for (const { points } of [base, top]) {
    const span = segment(points[0], points[1], frame)
    if (span.status === 'unavailable') return span
  }
  function midpoint([a, b]: Point2D[]) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }
  return vertical(segment(midpoint(base.points), midpoint(top.points), frame))
}

/** Unsigned angle at B in intrinsic pixels, [0, 180]. No ROM interpretation. */
export function includedImageAngle(
  frame: FrameSize, a: StandingLandmark, b: StandingLandmark, c: StandingLandmark,
): GeometryResult<'deg'> {
  const checked = validate(frame, a, b, c)
  if (checked.status === 'unavailable') return checked
  const [start, vertex, end] = checked.points
  const angle = calculateImageAngle2D(start, vertex, end, frame.width, frame.height)
  if (angle.status === 'available') return { status: 'available', value: angle.degrees, unit: 'deg' }
  if (angle.reason === 'missing-landmark') return unavailable('missing-image-landmark')
  if (angle.reason === 'non-finite-coordinate') return unavailable('non-finite-image-coordinate')
  return unavailable(angle.reason)
}

/** Unsigned 2D included angle using the cross and dot products of the rays at B. */
export function includedImageAngleAtan2(
  frame: FrameSize, a: StandingLandmark, b: StandingLandmark, c: StandingLandmark,
): GeometryResult<'deg'> {
  const checked = validate(frame, a, b, c)
  if (checked.status === 'unavailable') return checked
  const [start, vertex, end] = checked.points
  const u = segment(vertex, start, frame)
  if (u.status === 'unavailable') return u
  const v = segment(vertex, end, frame)
  if (v.status === 'unavailable') return v
  // Unit rays give the same angle and keep the products within finite bounds.
  const ux = u.x / u.length
  const uy = u.y / u.length
  const vx = v.x / v.length
  const vy = v.y / v.length
  return { status: 'available', value: Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy) * 180 / Math.PI, unit: 'deg' }
}

/** Ordered A to B, typically anatomical left to right. Positive when B is lower.
 * Using |dx| keeps the sign independent of which endpoint is screen-left.
 * Level is 0 degrees and vertical is +/-90 degrees. */
export function signedHorizontalInclination(frame: FrameSize, a: StandingLandmark, b: StandingLandmark): GeometryResult<'deg'> {
  const vector = pair(frame, a, b)
  if (vector.status === 'unavailable') return vector
  const value = vector.y === 0 ? 0 : Math.atan2(vector.y, Math.abs(vector.x)) * 180 / Math.PI
  return { status: 'available', value, unit: 'deg' }
}

/** B.y minus A.y in intrinsic image pixels. Positive when B is lower. */
export function signedVerticalDifference(frame: FrameSize, a: StandingLandmark, b: StandingLandmark): GeometryResult<'px'> {
  const vector = pair(frame, a, b)
  if (vector.status === 'unavailable') return vector
  return { status: 'available', value: vector.y === 0 ? 0 : vector.y, unit: 'px' }
}

/** Turn from A→B to B→C in the original image. Straight continuation is 0,
 * clockwise is positive, counterclockwise negative. An exact U-turn has no
 * unique sign. Reflecting the input coordinates reverses the turn, so only
 * mirror the display. No anatomical interpretation is assigned to the sign. */
export function signedJointDeviation(
  frame: FrameSize, a: StandingLandmark, b: StandingLandmark, c: StandingLandmark,
): GeometryResult<'deg'> {
  const checked = validate(frame, a, b, c)
  if (checked.status === 'unavailable') return checked
  const [start, vertex, end] = checked.points
  const incoming = segment(start, vertex, frame)
  if (incoming.status === 'unavailable') return incoming
  const outgoing = segment(vertex, end, frame)
  if (outgoing.status === 'unavailable') return outgoing
  // Normalize before the products to avoid overflow.
  const ux = incoming.x / incoming.length
  const uy = incoming.y / incoming.length
  const vx = outgoing.x / outgoing.length
  const vy = outgoing.y / outgoing.length
  const cross = ux * vy - uy * vx
  const dot = ux * vx + uy * vy
  // Allow roundoff in the unit-vector products for collinear segments.
  if (Math.abs(cross) <= 4 * Number.EPSILON) {
    if (dot < 0) return unavailable('ambiguous-reversal')
    return { status: 'available', value: 0, unit: 'deg' }
  }
  return { status: 'available', value: Math.atan2(cross, dot) * 180 / Math.PI, unit: 'deg' }
}
