import {
  includedImageAngleAtan2, selectStandingSide, signedHorizontalInclination,
  type FrameSize, type StandingLandmark,
} from '../standing/geometry'
import { jointAngleLandmarkIndices, type Point2D } from './jointAngles'
import { channelKey, type StandingDrawing } from './standingVisualization'

export type CobraSide = 'left' | 'right'
type SideLandmark = 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle' | 'footIndex'

type Measurement = {
  id: string
  label: string
  shortLabel: string
  landmarks: readonly [SideLandmark, SideLandmark, SideLandmark] | readonly [SideLandmark, SideLandmark]
}

export const cobraMeasurements = [
  { id: 'elbow', label: 'Elbow Angle', shortLabel: 'Elbow', landmarks: ['shoulder', 'elbow', 'wrist'] },
  { id: 'shoulder', label: 'Shoulder Angle', shortLabel: 'Shoulder', landmarks: ['elbow', 'shoulder', 'hip'] },
  { id: 'hip', label: 'Hip Angle', shortLabel: 'Hip', landmarks: ['shoulder', 'hip', 'knee'] },
  { id: 'knee', label: 'Knee Angle', shortLabel: 'Knee', landmarks: ['hip', 'knee', 'ankle'] },
  { id: 'ankle', label: 'Ankle Angle', shortLabel: 'Ankle', landmarks: ['knee', 'ankle', 'footIndex'] },
  { id: 'trunk', label: 'Trunk Inclination', shortLabel: 'Trunk', landmarks: ['hip', 'shoulder'] },
] as const satisfies readonly Measurement[]

export function cobraChannels(side: CobraSide) {
  return cobraMeasurements.map(({ id, landmarks }) => {
    const key = {
      observationId: id, view: `cobra-${side}-lateral` as const, side, proxy: id,
      method: landmarks.length === 2 ? 'unsigned-horizontal-inclination' : 'included-image-angle',
      unit: 'deg', projection: 'image-plane',
    } as const
    return { key, ids: [id] }
  })
}

function drawingPoint(landmark: StandingLandmark): Point2D {
  // Call only after the geometry check has verified finite x and y.
  const { x, y } = landmark as Point2D
  return { x, y }
}

export function measureCobra(size: FrameSize, landmarks: readonly StandingLandmark[], side: CobraSide) {
  const [, elbow, wrist] = side === 'left' ? jointAngleLandmarkIndices.leftElbow : jointAngleLandmarkIndices.rightElbow
  const points = { ...selectStandingSide(landmarks, side), elbow: landmarks[elbow], wrist: landmarks[wrist] }
  const channels = cobraChannels(side)
  const drawings: StandingDrawing[] = []
  const observations = cobraMeasurements.map(({ landmarks: names, shortLabel }, i) => {
    const [a, b, c] = names
    const geometry = c ? includedImageAngleAtan2(size, points[a], points[b], points[c])
      : signedHorizontalInclination(size, points[a], points[b])
    const { key } = channels[i]
    const metadata = { ...key, validationStatus: 'unvalidated' } as const
    if (geometry.status === 'unavailable') {
      return { ...metadata, availability: 'unavailable', value: null, reason: geometry.reason } as const
    }
    const value = Math.abs(geometry.value)
    drawings.push({
      key: channelKey(key), label: (side === 'left' ? 'L ' : 'R ') + shortLabel, degrees: value,
      reference: c ? 'included' : 'horizontal',
      vertex: drawingPoint(points[c ? b : a]), end: drawingPoint(points[c ?? b]),
      proximal: c ? drawingPoint(points[a]) : undefined,
    })
    return { ...metadata, availability: 'available', value, reason: null } as const
  })
  return { observations, drawings }
}
