import {
  angularError, assessments, epsilon, excursion, isAssessment, isRecord, orientation, signedDifference, snapshot, unavailable,
  type Assessment, type Camera, type Failure, type Landmarks,
} from './geometry'

// Synthetic canonical coordinates only: +x patient left, +y up, +z anterior.
// Two input axes cannot independently establish the source frame's handedness.
export type Vector = readonly [number, number, number]
export interface Basis { x: Vector; y: Vector; z: Vector }

function dot(a: Vector, b: Vector) {
  return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
}

function cross([x,y,z]: Vector, [a,b,c]: Vector): Vector {
  return [y*c - z*b, z*a - x*c, x*b - y*a]
}

function subtract(a: Vector, b: Vector): Vector {
  return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]
}

function midpoint(a: Vector, b: Vector): Vector {
  return [a[0]/2 + b[0]/2, a[1]/2 + b[1]/2, a[2]/2 + b[2]/2]
}

function isVector(v: unknown): v is Vector {
  return Array.isArray(v) && v.length === 3
    && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2])
}

export function normalize(v: Vector): Vector | null {
  if (!isVector(v)) return null
  const length = Math.hypot(...v)
  return Number.isFinite(length) && length > epsilon
    ? [v[0]/length, v[1]/length, v[2]/length] : null
}

export function validBasis(basis: Basis) {
  if (!isRecord(basis)) return false
  const { x, y, z } = basis
  return [x, y, z].every(v => isVector(v)
    && Math.abs(dot(v, v) - 1) <= epsilon)
    && Math.abs(dot(x,y)) <= epsilon && Math.abs(dot(x,z)) <= epsilon
    && Math.abs(dot(y,z)) <= epsilon && Math.abs(dot(cross(x,y), z) - 1) <= epsilon
}

const eps = Number.EPSILON

// Bound the Euclidean error of a normalized vector. For perturbation E < L,
// the distance between unit directions is at most 2E/L (triangle inequality).
// Reserve four epsilons for the 3D norm and component divisions.
function unitError(length: number, error: number) {
  return error >= length ? Infinity : 2 * (error / length) + 4 * eps
}

function conditionedBasis(kind: 'head' | 'torso', left: Vector, forwardOrUp: Vector,
  leftError: number, otherError: number) {
  if (kind !== 'head' && kind !== 'torso') return null
  const x = normalize(left), v = normalize(forwardOrUp)
  if (!x || !v) return null
  const xError = unitError(Math.hypot(...left), leftError)
  const vError = unitError(Math.hypot(...forwardOrUp), otherError)

  // (x cross v) cross x removes the lateral component without subtracting
  // nearly equal parallel vectors. The first cross has length sin(separation).
  // Bilinearity bounds input error by Ex + Ev + Ex*Ev for unit targets.
  // Each cross component has two products and a subtraction at unit scale.
  const normal = cross(x, v)
  const n = normalize(normal)
  if (!n) return null
  const nError = unitError(Math.hypot(...normal), xError + vError + xError*vError + 4*eps)
  if (nError >= 1) return null
  const axis = cross(n, x)
  const basis = kind === 'head'
    ? { x, y: [-n[0],-n[1],-n[2]] as Vector, z: axis }
    : { x, y: axis, z: n }
  const zError = kind === 'head' ? nError + xError + nError*xError + 4*eps : nError
  return validBasis(basis) ? { basis, xError, zError } : null
}

export function buildBasis(kind: 'head' | 'torso', left: Vector, forwardOrUp: Vector): Basis | null {
  return conditionedBasis(kind, left, forwardOrUp, 0, 0)?.basis ?? null
}

export function torsoForwardComponents(head: Basis, torso: Basis): Vector | null {
  if (!validBasis(head) || !validBasis(torso)) return null
  return [dot(torso.x, head.z), dot(torso.y, head.z), dot(torso.z, head.z)]
}

function yaw([x,,z]: Vector, radius: number) {
  const length = Math.hypot(x,z)
  if (radius >= length) return null
  const angle = orientation({ x: z, y: -x })
  return angle === null ? null : { angle, error: angularError(length, radius) }
}

// Allow input rounding, midpoint addition and subtraction at the original
// coordinate scale. Halving is exact for normal binary floating-point values.
function displacementError(...points: Vector[]) {
  return 4 * eps * Math.max(...points.map(p => Math.hypot(...p)))
}

export const yawRequirements = Object.freeze([0, 7, 8, 11, 12, 23, 24] as const)

export function experimentalYaw(
  id: Assessment, camera: Camera, landmarks: Landmarks<Vector>, neutral?: number,
) {
  if (!isAssessment(id)) return unavailable('unsupported-assessment')
  if (assessments[id].family !== 'yaw') return unavailable('unsupported-method')
  const view = snapshot(camera)
  if (!view || view.view !== 'frontal') return unavailable('wrong-camera-view')
  const metadata = {
    id, ...assessments[id], camera: view, method: 'earNoseForward/shoulderCentreline3D',
    unit: 'deg', validation: 'experimental',
  } as const
  const fail = (reason: Failure) => ({ ...metadata, ...unavailable(reason) } as const)
  if (!Array.isArray(landmarks) && !isRecord(landmarks)) return fail('missing-landmark')
  const vectors: Vector[] = []
  for (const index of yawRequirements) {
    if (!Object.hasOwn(landmarks, index)) return fail('missing-landmark')
    const v = landmarks[index]
    if (v == null) return fail('missing-landmark')
    if (!isVector(v)) return fail('invalid-coordinates')
    vectors.push(v)
  }
  const [nose, le, re, ls, rs, lh, rh] = vectors
  const head = conditionedBasis('head', subtract(le, re), subtract(nose, midpoint(le, re)),
    displacementError(le, re), displacementError(nose, le, re))
  const torso = conditionedBasis('torso', subtract(ls, rs), subtract(midpoint(ls, rs), midpoint(lh, rh)),
    displacementError(ls, rs), displacementError(ls, rs, lh, rh))
  if (!head || !torso) return fail('invalid-basis')
  const forward = torsoForwardComponents(head.basis, torso.basis)
  if (!forward) return fail('invalid-basis')
  // Each horizontal component is a dot product of two uncertain unit axes.
  // Include both input errors, their product and the five rounded operations.
  const componentError = (e: number) => head.zError + e + head.zError*e + 5*eps
  const h = yaw(head.basis.z, head.zError)
  const t = yaw(torso.basis.z, torso.zError)
  const r = yaw(forward, Math.hypot(componentError(torso.xError), componentError(torso.zError)))
  if (h === null || t === null || r === null) return fail('undefined-yaw')
  if ([h,t,r].some(({ angle, error }) => signedDifference(angle, 0, error) === null)) return fail('ambiguous-half-turn')
  // Relative yaw comes from the torso-frame projection, never scalar h - t.
  const raw = { ...metadata, head: h.angle, torso: t.angle, relative: r.angle }
  if (neutral === undefined) return { ...raw, status: 'orientation-only' } as const
  if (!Number.isFinite(neutral)) return fail('invalid-neutral')
  const fields = excursion(id, r.angle, neutral, r.error)
  if (!fields) return fail('ambiguous-half-turn')
  return { ...raw, ...fields, status: 'available' } as const
}
