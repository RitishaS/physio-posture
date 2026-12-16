import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { defaultMeasurementVisibility } from '../../../../shared/pose/measurementQuality'
import type { View } from './assessmentConfig'

type Point = { x: number; y: number }
type Line = readonly [Point, Point]
export type StandingTrace = { points: readonly Point[]; segments: readonly Line[]; guide: Line }

function midpoint(a: Point | undefined, b: Point | undefined) {
  return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : undefined
}

export function traceStandingPose(
  landmarks: readonly NormalizedLandmark[], view: View, videoWidth: number, videoHeight: number,
): StandingTrace | undefined {
  if (![videoWidth, videoHeight].every(value => Number.isFinite(value) && value > 0)) return
  const point = (index: number) => {
    const landmark = landmarks[index]
    if (!landmark || ![landmark.x, landmark.y, landmark.visibility].every(value => value >= 0 && value <= 1) ||
      landmark.visibility < defaultMeasurementVisibility) return
    return { x: landmark.x * videoWidth, y: landmark.y * videoHeight }
  }
  const left = [7, 11, 23, 25, 27].map(point)
  const right = [8, 12, 24, 26, 28].map(point)
  const profile = view === 'left' ? left : view === 'right' ? right : undefined
  const middle = left.map((p, i) => midpoint(p, right[i]))
  const [head, shoulder, , , ankle] = profile ?? middle
  if (!shoulder || !ankle || ankle.y <= shoulder.y) return

  // Compare relative image geometry at a common scale, anchored at the ankles.
  const scale = 185 / (ankle.y - shoulder.y)
  if (!Number.isFinite(scale)) return
  const project = (p: Point) => ({ x: 100 + (p.x - ankle.x) * scale, y: 265 + (p.y - ankle.y) * scale })
  const segments: Line[] = []
  function connect(a: Point | undefined, b: Point | undefined) {
    if (a && b) segments.push([project(a), project(b)])
  }
  if (profile) {
    profile.slice(1).forEach((p, i) => connect(profile[i], p))
  } else {
    connect(middle[0], middle[1])
    connect(middle[1], middle[2])
    for (const i of [1, 2]) connect(left[i], right[i])
    for (const side of [left, right]) {
      connect(side[2], side[3])
      connect(side[3], side[4])
    }
  }
  if (!segments.length) return
  const points = (profile ?? [middle[0], ...left.slice(1), ...right.slice(1)])
    .flatMap(p => p ? [project(p)] : [])
  return { points, segments, guide: [{ x: 100, y: Math.max(0, project(head ?? shoulder).y) }, { x: 100, y: 265 }] }
}

export function standingViewGuide(view: View): StandingTrace {
  const profile = view === 'left' || view === 'right'
  const x = view === 'left' ? 94 : 106
  const head = { x: profile ? x : 100, y: 45 }
  const left = [66, 77, 83, 85].map((x, i) => ({ x, y: [89, 153, 211, 265][i] }))
  const right = left.map(({ x, y }) => ({ x: 200 - x, y }))
  const axis = [{ x, y: 89 }, { x, y: 153 }, { x: 100, y: 211 }, { x: 100, y: 265 }]
  const segments: Line[] = profile ? [[head, axis[0]], [axis[0], axis[1]], [axis[1], axis[2]], [axis[2], axis[3]]]
    : [[head, { x: 100, y: 89 }], [{ x: 100, y: 89 }, { x: 100, y: 153 }],
      [left[0], right[0]], [left[1], right[1]], [left[1], left[2]], [left[2], left[3]],
      [right[1], right[2]], [right[2], right[3]]]
  return { points: [head, ...(profile ? axis : [...left, ...right])], segments,
    guide: [{ x: 100, y: 30 }, { x: 100, y: 282 }] }
}
