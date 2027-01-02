import type { Point2D } from '../pose/jointAngles'
import {
  angularError, assessments, excursion, isAssessment, isPoint, isRecord, orientation, signedDifference, snapshot, unavailable,
  type Assessment, type Camera, type Failure, type Landmarks,
} from './geometry'

// Each endpoint is the centroid of its explicitly selected anatomical landmarks.
type Segment = readonly [readonly number[], readonly number[]]
const centreline = [[23, 24], [11, 12]] as const
const rollHeads = {
  ears: [[8], [7]], eyes: [[5], [2]], outerEyes: [[6], [3]],
} as const
const rollTorsos = { shoulders: [[12], [11]], centreline } as const

function pitchReferences(side: 'left' | 'right') {
  const [ear, eye, hip, shoulder] = side === 'left' ? [7, 2, 23, 11] : [8, 5, 24, 12]
  return {
    heads: {
      earEye: [[ear], [eye]], earNose: [[ear], [0]], earMidpoint: [[ear], [eye, 0]],
    },
    torsos: { nearSide: [[hip], [shoulder]], centreline },
  } as const
}

type Pitch = ReturnType<typeof pitchReferences>
export type PlanarMethod =
  | { head: keyof Pitch['heads']; torso: keyof Pitch['torsos'] }
  | { head: keyof typeof rollHeads; torso: keyof typeof rollTorsos }

export function references(id: Assessment, camera: Camera, method: PlanarMethod) {
  const view = snapshot(camera)
  if (!isAssessment(id) || !view) return null
  const refs = selectReferences(id, view, method)
  if (!refs) return null
  // Keep shared landmark tables private even for untyped consumers.
  const copy = ([a, b]: Segment): Segment => [[...a], [...b]]
  return { head: copy(refs.head), torso: copy(refs.torso) }
}

function selectReferences(id: Assessment, camera: Camera, method: PlanarMethod) {
  if (!isRecord(method)) return null
  const { head, torso } = method
  if (typeof head !== 'string' || typeof torso !== 'string') return null
  const { family } = assessments[id]
  const refs = family === 'pitch' && camera.view === 'lateral'
    && (camera.side === 'left' || camera.side === 'right')
    ? pitchReferences(camera.side)
    : family === 'roll' && camera.view === 'frontal' && camera.side === undefined
      ? { heads: rollHeads, torsos: rollTorsos } : null
  if (!refs || !Object.hasOwn(refs.heads, head) || !Object.hasOwn(refs.torsos, torso)) return null
  const heads: Record<string, Segment> = refs.heads
  const torsos: Record<string, Segment> = refs.torsos
  return { head: heads[head], torso: torsos[torso], name: head + '/' + torso, horizontal: torso === 'shoulders' }
}

export interface Frame {
  width: number
  height: number
  // Only describes the detector pixels. CSS preview mirroring never enters measurement.
  inputMirrored: boolean
}

function frameSnapshot(frame: Frame): Frame | null {
  if (!isRecord(frame)) return null
  const { width, height, inputMirrored } = frame
  return typeof inputMirrored === 'boolean' && [width, height].every(n => Number.isSafeInteger(n) && n > 0)
    ? { width, height, inputMirrored } : null
}

export function canonicalPoint(p: Point2D, frame: Frame, camera: Camera): Point2D | null {
  const view = snapshot(camera)
  const dimensions = frameSnapshot(frame)
  return view && dimensions ? project(p, dimensions, view) : null
}

function project(p: Point2D, frame: Frame, camera: Camera): Point2D | null {
  if (!isPoint(p)) return null
  const x = frame.width * (frame.inputMirrored ? 1 - p.x : p.x)
  const y = frame.height * (1 - p.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x: camera.side === 'left' && x !== 0 ? -x : x, y }
}

function segmentAngle(points: Map<number, Point2D>, [start, end]: Segment, frame: Frame) {
  function centroid(indices: readonly number[]) {
    let x = 0, y = 0
    for (const index of indices) {
      const point = points.get(index)!
      x += point.x / indices.length
      y += point.y / indices.length
    }
    return { x, y }
  }
  const a = centroid(start), b = centroid(end)
  const x = b.x - a.x, y = b.y - a.y
  const angle = orientation({ x, y })
  if (angle === null) return null
  // Bound each endpoint per axis at the larger of frame and coordinate scale.
  // Normalization, mirror, inversion, pixel multiplication, midpoint and
  // subtraction each cost at most one rounding (unit roundoff = EPSILON/2).
  // Allow eight roundings per endpoint, then add both endpoint bounds.
  const scale = Math.hypot(Math.max(frame.width, Math.abs(a.x), Math.abs(b.x)),
    Math.max(frame.height, Math.abs(a.y), Math.abs(b.y)))
  return { angle, error: angularError(Math.hypot(x,y), 8 * Number.EPSILON * scale) }
}

export function planar(
  id: Assessment, camera: Camera, method: PlanarMethod, frame: Frame,
  landmarks: Landmarks<Point2D>, neutral?: number,
) {
  if (!isAssessment(id)) return unavailable('unsupported-assessment')
  const input = isRecord(camera) ? { view: camera.view, side: camera.side } : null
  const view = input && snapshot(input)
  if (!view || view.view !== assessments[id].view) {
    return unavailable(input?.view === 'lateral' && !view
      ? 'unknown-camera-side' : 'wrong-camera-view')
  }
  const refs = selectReferences(id, view, method)
  if (!refs) return unavailable('unsupported-method')
  const metadata = {
    id, ...assessments[id], camera: view, method: refs.name,
    unit: 'deg', validation: 'experimental',
  } as const
  const fail = (reason: Failure) => ({ ...metadata, ...unavailable(reason) } as const)
  const dimensions = frameSnapshot(frame)
  if (!dimensions) return fail('invalid-image-dimensions')
  if (!Array.isArray(landmarks) && !isRecord(landmarks)) return fail('missing-landmark')
  const points = new Map<number, Point2D>()
  for (const index of [...refs.head, ...refs.torso].flat()) {
    if (!Object.hasOwn(landmarks, index)) return fail('missing-landmark')
    const p = landmarks[index]
    if (p == null) return fail('missing-landmark')
    const point = project(p, dimensions, view)
    if (!point) return fail('invalid-coordinates')
    points.set(index, point)
  }
  const cranial = segmentAngle(points, refs.head, dimensions)
  const axis = segmentAngle(points, refs.torso, dimensions)
  if (cranial === null) return fail('degenerate-head-vector')
  if (axis === null) return fail('degenerate-torso-vector')
  const head = cranial.angle
  const torso = refs.horizontal ? axis.angle : signedDifference(axis.angle, 90, axis.error)
  if (torso === null) return fail('ambiguous-half-turn')
  const uncertainty = cranial.error + axis.error
  const relative = signedDifference(head, torso, uncertainty)
  if (relative === null) return fail('ambiguous-half-turn')
  const raw = { ...metadata, head, torso, relative }
  if (neutral === undefined) return { ...raw, status: 'orientation-only' } as const
  if (!Number.isFinite(neutral)) return fail('invalid-neutral')
  const fields = excursion(id, relative, neutral, uncertainty)
  if (!fields) return fail('ambiguous-half-turn')
  return { ...raw, ...fields, status: 'available' } as const
}
