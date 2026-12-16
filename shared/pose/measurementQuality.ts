/** Experimental measurement filter with no clinical validation. */
export const defaultMeasurementVisibility = 0.70

interface ImageLandmark {
  readonly x?: number
  readonly y?: number
  readonly visibility?: number
}

type Landmark = ImageLandmark | undefined

export type MeasurementQualityFailure =
  | 'invalid-visibility-threshold'
  | 'missing-image-landmark'
  | 'missing-image-coordinate'
  | 'non-finite-image-coordinate'
  | 'image-landmark-out-of-frame'
  | 'missing-visibility'
  | 'non-finite-visibility'
  | 'visibility-out-of-range'
  | 'visibility-below-threshold'

export type MeasurementQuality =
  | { status: 'passed'; minimumVisibility: number }
  | { status: 'failed'; minimumVisibility: number | undefined; reason: MeasurementQualityFailure }

function isUnitValue(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1
}

/** Validate the normalized landmarks required by a joint measurement or reference guide. */
export function evaluateMeasurementQuality(
  landmarks: readonly [Landmark, Landmark] | readonly [Landmark, Landmark, Landmark],
  threshold = defaultMeasurementVisibility,
): MeasurementQuality {
  const visibility = landmarks.map((landmark) => landmark?.visibility)
  const minimumVisibility = visibility.every(isUnitValue) ? Math.min(...visibility) : undefined
  const failed = (reason: MeasurementQualityFailure): MeasurementQuality => ({
    status: 'failed', minimumVisibility, reason,
  })

  // This order makes the reported failure independent of landmark order.
  if (!isUnitValue(threshold)) return failed('invalid-visibility-threshold')
  if (landmarks.some((landmark) => landmark === undefined)) return failed('missing-image-landmark')
  const coordinates = landmarks.flatMap((landmark) => [landmark?.x, landmark?.y])
  if (coordinates.some((coordinate) => coordinate === undefined)) return failed('missing-image-coordinate')
  if (!coordinates.every(Number.isFinite)) return failed('non-finite-image-coordinate')
  if (!coordinates.every(isUnitValue)) return failed('image-landmark-out-of-frame')
  if (visibility.includes(undefined)) return failed('missing-visibility')
  if (!visibility.every(Number.isFinite)) return failed('non-finite-visibility')
  if (minimumVisibility === undefined) return failed('visibility-out-of-range')
  if (minimumVisibility < threshold) return failed('visibility-below-threshold')
  return { status: 'passed', minimumVisibility }
}
