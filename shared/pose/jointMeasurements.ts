import {
  calculateImageAngle2D,
  calculateWorldAngle3D,
  jointAngleLandmarkIndices,
} from './jointAngles'
import type { AngleResult } from './jointAngles'
import type { DetectedPose } from './poseDetection'
import { defaultMeasurementVisibility, evaluateMeasurementQuality } from './measurementQuality'
import type { MeasurementQuality, MeasurementQualityFailure } from './measurementQuality'

export type MeasurementMethod = 'image' | 'world'
export const defaultMeasurementMethod: MeasurementMethod = 'image'

export const measuredJoints = [
  { key: 'leftShoulder', label: 'Left shoulder' },
  { key: 'rightShoulder', label: 'Right shoulder' },
  { key: 'leftElbow', label: 'Left elbow' },
  { key: 'rightElbow', label: 'Right elbow' },
  { key: 'leftKnee', label: 'Left knee' },
  { key: 'rightKnee', label: 'Right knee' },
] as const

type Measurement = (AngleResult | {
  status: 'unavailable'
  reason: 'missing-world-landmarks' | MeasurementQualityFailure
}) & { quality: MeasurementQuality }
type MeasurementSnapshot = readonly Measurement[] | undefined

export function measureJointAngles(
  pose: DetectedPose,
  method: MeasurementMethod,
  width: number,
  height: number,
  minimumVisibility = defaultMeasurementVisibility,
): Measurement[] {
  return measuredJoints.map(({ key }) => {
    const [a, b, c] = jointAngleLandmarkIndices[key]
    const image = pose.landmarks
    const quality = evaluateMeasurementQuality([image[a], image[b], image[c]], minimumVisibility)
    if (quality.status === 'failed') return { status: 'unavailable', reason: quality.reason, quality }
    if (method === 'image') {
      return { ...calculateImageAngle2D(image[a], image[b], image[c], width, height), quality }
    }

    const world = pose.worldLandmarks
    if (!world?.length) return { status: 'unavailable', reason: 'missing-world-landmarks', quality }
    return { ...calculateWorldAngle3D(world[a], world[b], world[c]), quality }
  })
}

const publicationIntervalMs = 200

export function createJointMeasurementStream(
  publish: (measurements: MeasurementSnapshot) => void,
  now = () => performance.now(),
  minimumVisibility = defaultMeasurementVisibility,
) {
  let method: MeasurementMethod = defaultMeasurementMethod
  let displayed: MeasurementSnapshot
  let publishedAt = -Infinity

  function clear(notify = true) {
    const hadMeasurements = displayed !== undefined
    displayed = undefined
    if (hadMeasurements && notify) publish(undefined)
  }

  return {
    clear,
    selectMethod(nextMethod: MeasurementMethod) {
      if (nextMethod === method) return
      method = nextMethod
      clear()
    },
    acceptPose(pose: DetectedPose | undefined, width: number, height: number) {
      if (!pose) {
        clear()
        return
      }

      const next = measureJointAngles(pose, method, width, height, minimumVisibility)
      const time = now()
      if (time - publishedAt >= publicationIntervalMs) {
        displayed = next
        publishedAt = time
        publish(next)
        return next
      }

      // Publish validity losses immediately without refreshing other numeric values.
      // Suppressed numeric values are discarded. Only a fresh frame can publish them.
      const previous = displayed
      if (previous && next.some((result, index) => result.status === 'unavailable' && (
        previous[index].status === 'available' ||
        (previous[index].quality.minimumVisibility !== undefined && result.quality.minimumVisibility === undefined)
      ))) {
        displayed = next.map((result, index) => result.status === 'unavailable' ? result : previous[index])
        publish(displayed)
      }
      return next
    },
  }
}
