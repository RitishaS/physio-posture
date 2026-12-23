import { selectStandingSide, type FrameSize, type StandingLandmark } from '../standing/geometry'
import type { StandingObservationResult, StandingView } from '../standing/observations'

type Channel = { view: string; observationId: string; side: string }
export const channelKey = (row: Channel) => [row.view, row.observationId, row.side].join('/')

export interface StandingFrame {
  view: StandingView
  size: FrameSize
  observations: readonly StandingObservationResult[]
  isCurrent: () => boolean
}

type Point = { x: number; y: number }
export interface StandingDrawing {
  key: string
  label: string
  degrees: number
  vertex: Point
  end: Point
  reference: 'horizontal' | 'vertical' | 'continuation' | 'included'
  proximal?: Point
}

export interface AngleDrawingFrame {
  size: FrameSize
  drawings: readonly StandingDrawing[]
  isCurrent: () => boolean
}

// Only resolve drawing anchors. Quality, direction and magnitude come from
// the approved observation for this exact detector frame.
export function standingDrawings(frame: StandingFrame, landmarks: readonly StandingLandmark[],
  selected: readonly string[]): StandingDrawing[] {
  if (!selected.length) return []
  const left = selectStandingSide(landmarks, 'left')
  const right = selectStandingSide(landmarks, 'right')
  const drawings: StandingDrawing[] = []
  for (const row of frame.observations) {
    if (row.view !== frame.view || row.availability !== 'available' || !Number.isFinite(row.value)) continue
    const key = channelKey(row)
    if (!selected.includes(key)) continue
    const side = row.side === 'left' ? left : right
    const prefix = row.side === 'bilateral' ? '' : row.side === 'left' ? 'L ' : 'R '
    function anchor(name: 'ear' | 'shoulder' | 'hip') {
      if (row.side !== 'bilateral') return side[name]
      const a = left[name]
      const b = right[name]
      if (!point(a) || !point(b)) return
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    const degrees = row.value
    function add(label: string, reference: StandingDrawing['reference'], vertex: StandingLandmark,
      end: StandingLandmark, proximal?: StandingLandmark) {
      if (!point(vertex) || !point(end)) return
      if ((reference === 'continuation' || reference === 'included') && !point(proximal)) return
      drawings.push({ key, label: prefix + label, degrees, reference, vertex, end,
        proximal: point(proximal) ? proximal : undefined })
    }
    switch (row.proxy) {
      case 'shoulder': add('Shoulders', 'horizontal', left.shoulder, right.shoulder); break
      case 'hip': add('Hips', 'horizontal', left.hip, right.hip); break
      case 'hip-shoulder': add('Trunk', 'vertical', anchor('hip'), anchor('shoulder')); break
      case 'shoulder-ear': add('Ear', 'vertical', anchor('shoulder'), anchor('ear')); break
      case 'ankle-knee': add('Shin', 'vertical', side.ankle, side.knee); break
      case 'hip-knee-ankle': add('Knee', 'continuation', side.knee, side.ankle, side.hip); break
      case 'knee-ankle-foot-index': add('Ankle', 'included', side.ankle, side.footIndex, side.knee); break
    }
  }
  return drawings
}

function point(p: StandingLandmark): p is Point {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y)
}
