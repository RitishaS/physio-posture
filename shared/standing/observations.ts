import {
  selectStandingSide, signedHorizontalInclination, signedJointDeviation, signedVerticalDifference,
  type FrameSize, type GeometryResult, type StandingLandmark,
} from './geometry'

export type StandingView = 'anterior' | 'posterior' | 'left-lateral' | 'right-lateral'
export type ObservationSide = 'bilateral' | 'left' | 'right'

// One entry per calculation. Paired roadmap IDs retain the SAME signed
// measurement; neither sign selects a finding. All anchors are Pose proxies.
const knee = { proxy: 'hip-knee-ankle', method: 'signed-joint-deviation', unit: 'deg' } as const
const shoulderHeight = { proxy: 'shoulder', method: 'signed-vertical-difference', unit: 'px' } as const
const inclination = { method: 'signed-horizontal-inclination', unit: 'deg' } as const

export const standingDefinitions = [
  { ids: ['A01'], views: ['anterior'], proxy: 'eye', ...inclination },
  { ids: ['A04'], views: ['anterior'], ...shoulderHeight },
  { ids: ['A05'], views: ['anterior'], proxy: 'shoulder', ...inclination },
  { ids: ['A10'], views: ['anterior'], proxy: 'hip', ...inclination },
  { ids: ['A11', 'A12'], views: ['anterior'], ...knee },
  { ids: ['L10', 'L11'], views: ['left-lateral', 'right-lateral'], ...knee },
  { ids: ['P02'], views: ['posterior'], ...shoulderHeight },
  { ids: ['P10'], views: ['posterior'], ...knee },
] as const

type Definition = typeof standingDefinitions[number]
export type StandingObservationId = Definition['ids'][number]
type Geometry = GeometryResult<'deg' | 'px'>
type Failure = Extract<Geometry, { status: 'unavailable' }>['reason'] | 'unsupported-view'

export type StandingObservationResult = {
  observationId: StandingObservationId
  view: string
  side: ObservationSide
  projection: 'image-plane'
  proxy: Definition['proxy']
  method: Definition['method']
  unit: Definition['unit']
  validationStatus: 'unvalidated'
} & (
  | { availability: 'available'; value: number; reason: null }
  | { availability: 'unavailable'; value: null; reason: Failure }
)

function sidesFor(definition: Definition, view: string): readonly ObservationSide[] {
  if (definition.proxy !== 'hip-knee-ankle') return ['bilateral']
  if (definition.views.some(v => v === view)) {
    if (view === 'left-lateral') return ['left']
    if (view === 'right-lateral') return ['right']
  }
  return ['left', 'right']
}

/**
 * Evaluate one unmirrored detector frame. Omit ids for all candidates in the
 * selected view. Explicit out-of-view requests return unsupported-view, as
 * does an unknown view (all requested candidates, or the whole catalogue).
 *
 * Provisional S01.1 signs: anatomical right below left is positive for pairs.
 * Knees use clockwise-positive hip → knee → ankle turns in original pixels,
 * independent of display mirroring. A10 is hip-line inclination only.
 */
export function measureStandingObservations(
  view: string,
  frame: FrameSize | null | undefined,
  landmarks: readonly StandingLandmark[] | null | undefined,
  ids?: readonly StandingObservationId[],
): StandingObservationResult[] {
  const results: StandingObservationResult[] = []
  const knownView = standingDefinitions.some(d => d.views.some(v => v === view))
  const size = frame ?? { width: 0, height: 0 }
  const legs = {
    left: selectStandingSide(landmarks ?? [], 'left'),
    right: selectStandingSide(landmarks ?? [], 'right'),
  }

  function calculate(definition: Definition, side: ObservationSide): Geometry {
    if (definition.proxy === 'hip-knee-ankle') {
      const { hip, knee, ankle } = legs[side === 'left' ? 'left' : 'right']
      return signedJointDeviation(size, hip, knee, ankle)
    }
    const a = legs.left[definition.proxy]
    const b = legs.right[definition.proxy]
    return definition.method === 'signed-vertical-difference'
      ? signedVerticalDifference(size, a, b)
      : signedHorizontalInclination(size, a, b)
  }

  for (const definition of standingDefinitions) {
    const supported = definition.views.some(v => v === view)
    if (!ids && knownView && !supported) continue
    const requested = definition.ids.filter(id => !ids || ids.includes(id))
    if (!requested.length) continue
    for (const side of sidesFor(definition, view)) {
      const geometry = supported ? calculate(definition, side) : undefined
      const outcome = geometry?.status === 'available'
        ? { availability: 'available', value: geometry.value, reason: null } as const
        : { availability: 'unavailable', value: null, reason: geometry?.reason ?? 'unsupported-view' } as const
      for (const observationId of requested) {
        results.push({
          observationId, view, side, projection: 'image-plane', proxy: definition.proxy,
          method: definition.method, unit: definition.unit, validationStatus: 'unvalidated', ...outcome,
        })
      }
    }
  }
  return results
}
