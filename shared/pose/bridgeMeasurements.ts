import {
  includedImageAngleAtan2, selectStandingSide, signedHorizontalInclination, signedVerticalInclination,
  type FrameSize, type GeometryResult, type StandingLandmark,
} from '../standing/geometry'
import { channelKey, type StandingDrawing } from './standingVisualization'

export type BridgeSide = 'left' | 'right'

export const bridgeMeasurements = [
  { id: 'trunk', label: 'Trunk inclination', shortLabel: 'Trunk', method: 'signed-horizontal-inclination' },
  { id: 'trunk_thigh', label: 'Trunk–thigh alignment deviation', shortLabel: 'Trunk–thigh', method: 'alignment-deviation' },
  { id: 'knee', label: 'Knee flexion', shortLabel: 'Knee', method: 'flexion' },
  { id: 'shank', label: 'Tibial inclination', shortLabel: 'Shank', method: 'signed-vertical-inclination' },
] as const
export const bridgePreview = [
  ...bridgeMeasurements,
  { id: 'ankle', label: 'Shank–foot angle (exploratory, live only)', shortLabel: 'Ankle (exploratory)', method: 'included-image-angle' },
] as const

export function bridgeChannels(side: BridgeSide) {
  return bridgePreview.map(({ id, method }) => ({
    key: {
      observationId: id, side, view: `bridge-${side}-lateral` as const, proxy: id, method,
      unit: 'deg', projection: 'image-plane',
    } as const,
    ids: [id],
  }))
}

// The geometry helpers validate the coordinates before a point is used for drawing.
function drawingPoint(point: StandingLandmark) {
  return { x: point!.x!, y: point!.y! }
}

function deviation(angle: GeometryResult<'deg'>): GeometryResult<'deg'> {
  return angle.status === 'available' ? { ...angle, value: 180 - angle.value } : angle
}

function elevation(size: FrameSize, start: StandingLandmark, end: StandingLandmark): GeometryResult<'deg'> {
  const angle = signedHorizontalInclination(size, start, end)
  return angle.status === 'available' ? { ...angle, value: -angle.value } : angle
}

export function measureBridge(size: FrameSize, landmarks: readonly StandingLandmark[], side: BridgeSide) {
  const { shoulder, hip, knee, ankle, heel, footIndex } = selectStandingSide(landmarks, side)
  const channels = bridgeChannels(side)
  const drawings: StandingDrawing[] = []
  const trunk = elevation(size, shoulder, hip)
  const alignment = deviation(includedImageAngleAtan2(size, shoulder, hip, knee))
  const flexion = deviation(includedImageAngleAtan2(size, hip, knee, ankle))
  const tibia = signedVerticalInclination(size, ankle, knee)
  const body = signedHorizontalInclination(size, shoulder, ankle)
  const foot = elevation(size, heel, footIndex)
  const ankleAngle = foot.status === 'available' ? includedImageAngleAtan2(size, knee, ankle, footIndex) : foot
  const direction = body.status === 'available' ? Math.sign(ankle!.x! - shoulder!.x!) : 0

  function shankInclination() {
    if (tibia.status === 'unavailable') return tibia
    if (body.status === 'unavailable') return body
    if (!direction) return { status: 'unavailable', reason: 'ambiguous-direction' } as const
    if (knee!.y! >= ankle!.y!) return { status: 'unavailable', reason: 'knee-not-above-ankle' } as const
    return { ...tibia, value: direction * tibia.value }
  }

  function reading(index: number, angle: ReturnType<typeof shankInclination>, reference: StandingDrawing['reference'],
    vertex: StandingLandmark, end: StandingLandmark, proximal?: StandingLandmark) {
    const metadata = { ...channels[index].key, validationStatus: 'unvalidated' } as const
    if (angle.status === 'unavailable') {
      return { ...metadata, availability: 'unavailable', value: null, reason: angle.reason } as const
    }
    // Both screen orientations must display level segments as +0.
    const value = angle.value === 0 ? 0 : angle.value
    drawings.push({
      key: channelKey(metadata), label: (side === 'left' ? 'L ' : 'R ') + bridgePreview[index].shortLabel,
      degrees: value, reference, vertex: drawingPoint(vertex), end: drawingPoint(end),
      proximal: proximal ? drawingPoint(proximal) : undefined,
    })
    return { ...metadata, availability: 'available', value, reason: null } as const
  }

  const observations = [
    reading(0, trunk, 'horizontal', shoulder, hip),
    reading(1, alignment, 'continuation', hip, knee, shoulder),
    reading(2, flexion, 'continuation', knee, ankle, hip),
    reading(3, shankInclination(), 'vertical', ankle, knee),
    reading(4, ankleAngle, 'included', ankle, footIndex, knee),
  ]
  return {
    observations, drawings, direction,
    footInclination: foot.status === 'available' ? foot.value : null,
  }
}
