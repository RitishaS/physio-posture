import type { Point2D } from './jointAngles'
import { evaluateMeasurementQuality } from './measurementQuality'

type ImageLandmark = Readonly<Point2D & { visibility: number }>

interface Segment {
  start: Point2D
  end: Point2D
}

interface LandmarkPair extends Segment {
  midpoint: Point2D
}

export interface PostureDeviation extends Segment {
  anchor: Point2D
  axis: 'horizontal' | 'vertical'
  degrees: number
}

function validatedPair(start: ImageLandmark | undefined, end: ImageLandmark | undefined): LandmarkPair | undefined {
  if (!start || !end || evaluateMeasurementQuality([start, end]).status !== 'passed') return
  return { start, end, midpoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 } }
}

export function getPostureLandmarks(landmarks: readonly (ImageLandmark | undefined)[]) {
  return {
    shoulders: validatedPair(landmarks[11], landmarks[12]),
    hips: validatedPair(landmarks[23], landmarks[24]),
  }
}

export function measurePostureDeviations(
  { shoulders, hips }: ReturnType<typeof getPostureLandmarks>,
  width: number,
  height: number,
) {
  function measure(segment: Segment, anchor: Point2D, axis: PostureDeviation['axis']): PostureDeviation | undefined {
    const { start, end } = segment
    const dx = Math.abs((end.x - start.x) * width)
    const dy = Math.abs((end.y - start.y) * height)
    // Reject numerically coincident endpoints in intrinsic video pixels.
    if (Math.hypot(dx, dy) <= 1e-12) return
    const radians = axis === 'horizontal' ? Math.atan2(dy, dx) : Math.atan2(dx, dy)
    return { start, end, anchor, axis, degrees: radians * 180 / Math.PI }
  }

  const validDimensions = Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
  return {
    shoulder: validDimensions && shoulders ? measure(shoulders, shoulders.midpoint, 'horizontal') : undefined,
    hip: validDimensions && hips ? measure(hips, hips.midpoint, 'horizontal') : undefined,
    trunk: validDimensions && shoulders && hips
      ? measure({ start: hips.midpoint, end: shoulders.midpoint }, hips.midpoint, 'vertical')
      : undefined,
  }
}
