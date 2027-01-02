import type { Point2D } from '../pose/jointAngles'

const definitions = {
  'sitting-cervical-flexion': { family: 'pitch', direction: 'flexion', view: 'lateral', sign: 1 },
  'sitting-cervical-extension': { family: 'pitch', direction: 'extension', view: 'lateral', sign: -1 },
  'sitting-cervical-lateral-flexion-right': { family: 'roll', direction: 'right', view: 'frontal', sign: 1 },
  'sitting-cervical-lateral-flexion-left': { family: 'roll', direction: 'left', view: 'frontal', sign: -1 },
  'sitting-cervical-rotation-right': { family: 'yaw', direction: 'right', view: 'frontal', sign: 1 },
  'sitting-cervical-rotation-left': { family: 'yaw', direction: 'left', view: 'frontal', sign: -1 },
} as const

for (const definition of Object.values(definitions)) Object.freeze(definition)
export const assessments = Object.freeze(definitions)
export type Assessment = keyof typeof assessments
export type Camera = Readonly<{ view: 'lateral'; side: 'left' | 'right' } | { view: 'frontal'; side?: never }>
// Arrays and indexed records may omit unused indices. Required indices must be own properties.
export type Landmarks<P> = Readonly<Partial<Record<number, P | null>>>

// Numerical tolerance in input units, not a tracking quality threshold.
export const epsilon = 1e-12

export function isAssessment(id: unknown): id is Assessment {
  return typeof id === 'string' && Object.hasOwn(assessments, id)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// Invalid configurations have no camera snapshot. Copy only validated primitive fields.
export function snapshot(camera: unknown): Camera | null {
  if (!isRecord(camera)) return null
  const { view, side } = camera
  if (view === 'frontal' && side === undefined) return Object.freeze({ view })
  if (view === 'lateral' && (side === 'left' || side === 'right')) return Object.freeze({ view, side })
  return null
}

export function isPoint(point: unknown): point is Point2D {
  return isRecord(point) && Number.isFinite(point.x) && Number.isFinite(point.y)
}

export function orientation(point: Point2D) {
  if (!isPoint(point)) return null
  const { x, y } = point
  const length = Math.hypot(x, y)
  if (!Number.isFinite(length) || length <= epsilon) return null
  const angle = Math.atan2(y, x) * 180 / Math.PI
  return angle === 0 ? 0 : angle
}

// Allow roundoff from atan2, degree conversion and subtraction at a full turn.
// Eight machine epsilons at 360 degrees (~6.4e-13 deg) is far below 1e-9 deg.
const halfTurnRoundoff = 8 * Number.EPSILON * 360

function principal(angle: number) {
  const r = angle % 360
  return r > 180 ? r - 360 : r < -180 ? r + 360 : r
}

// A perturbation disk of radius error around a vector of length L subtends
// asin(error/L) on either side. A disk containing the origin has no stable direction.
export function angularError(length: number, error: number) {
  return error >= length ? 180 : Math.asin(error / length) * 180 / Math.PI
}

export function signedDifference(current: number, reference: number, uncertainty = 0) {
  if (!Number.isFinite(current) || !Number.isFinite(reference)) return null
  const delta = principal(principal(current) - principal(reference))
  if (!Number.isFinite(uncertainty) || uncertainty < 0 || 180 - Math.abs(delta) <= halfTurnRoundoff + uncertainty) return null
  return delta === 0 ? 0 : delta
}

export function circularMean(samples: readonly number[]) {
  if (!Array.isArray(samples) || !samples.length) return null
  // Array.every skips holes. Reject incomplete collections before summing.
  for (let i = 0; i < samples.length; i++) {
    if (!Object.hasOwn(samples, i) || !Number.isFinite(samples[i])) return null
  }
  let x = 0, y = 0
  for (const sample of samples) {
    const angle = principal(sample) * Math.PI / 180
    x += Math.cos(angle)
    y += Math.sin(angle)
  }
  return orientation({ x: x / samples.length, y: y / samples.length })
}

export type Failure = 'unsupported-assessment' | 'wrong-camera-view' | 'unknown-camera-side'
  | 'unsupported-method' | 'invalid-image-dimensions' | 'missing-landmark' | 'invalid-coordinates'
  | 'degenerate-head-vector' | 'degenerate-torso-vector' | 'ambiguous-half-turn'
  | 'invalid-neutral' | 'invalid-basis' | 'undefined-yaw'

export function unavailable(reason: Failure) {
  return { status: 'unavailable', reason, unit: 'deg', validation: 'experimental' } as const
}

// Numerical fields only. Each engine derives its own orientation from validated geometry.
// C01.4 must match the scalar neutral to the same method, view, side and coordinate convention.
export function excursion(id: Assessment, relative: number, neutral: number, uncertainty = 0) {
  if (!isAssessment(id) || !Number.isFinite(relative) || !Number.isFinite(neutral)) return null
  const change = signedDifference(relative, neutral, uncertainty)
  if (change === null) return null
  const { family, sign } = assessments[id]
  const signed = Math.abs(change) <= epsilon ? 0 : family === 'pitch' ? -change : change
  const requested = sign * signed
  return { signed, directional: Math.max(0, requested), opposite: requested < 0 } as const
}
