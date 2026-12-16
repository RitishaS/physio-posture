import {
  includedImageAngle, signedMidpointInclination, signedVerticalInclination,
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
const allViews = ['anterior', 'posterior', 'left-lateral', 'right-lateral'] as const
const vertical = { views: allViews, method: 'signed-vertical-inclination', unit: 'deg' } as const

export const standingDefinitions = [
  { ids: ['A01'], views: ['anterior'], proxy: 'eye', ...inclination },
  { ids: ['A04'], views: ['anterior'], ...shoulderHeight },
  { ids: ['A05'], views: ['anterior'], proxy: 'shoulder', ...inclination },
  { ids: ['A10'], views: ['anterior'], proxy: 'hip', ...inclination },
  { ids: ['A11', 'A12'], views: ['anterior'], ...knee },
  { ids: ['L10', 'L11'], views: ['left-lateral', 'right-lateral'], ...knee },
  { ids: ['P02'], views: ['posterior'], ...shoulderHeight },
  { ids: ['P10'], views: ['posterior'], ...knee },
  { ids: ['posterior-shoulder-inclination'], views: ['posterior'], proxy: 'shoulder', ...inclination },
  { ids: ['posterior-hip-inclination'], views: ['posterior'], proxy: 'hip', ...inclination },
  { ids: ['trunk-inclination'], proxy: 'hip-shoulder', ...vertical },
  { ids: ['ear-shoulder-inclination'], proxy: 'shoulder-ear', ...vertical },
  { ids: ['lower-leg-inclination'], proxy: 'ankle-knee', ...vertical },
  { ids: ['ankle-included-angle'], views: ['left-lateral', 'right-lateral'],
    proxy: 'knee-ankle-foot-index', method: 'included-image-angle', unit: 'deg' },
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
  if (definition.views.some(v => v === view)) {
    if (view === 'left-lateral') return ['left']
    if (view === 'right-lateral') return ['right']
  }
  return definition.proxy === 'hip-knee-ankle' || definition.proxy === 'ankle-knee' ||
    definition.proxy === 'knee-ankle-foot-index' ? ['left', 'right'] : ['bilateral']
}

const geometricLabels = {
  shoulder: 'Shoulder-line inclination',
  hip: 'Hip-line inclination',
  'shoulder-ear': 'Ear-to-shoulder inclination',
  'hip-shoulder': 'Trunk inclination',
  'hip-knee-ankle': 'Knee deviation',
  'ankle-knee': 'Lower-leg inclination',
  'knee-ankle-foot-index': 'Ankle included angle',
} as const

// One entry per physical channel. Retain the first existing ID as the lookup
// key; its name or the angle's sign never selects a clinical finding.
export function standingDisplayCatalogue(view: StandingView) {
  return standingDefinitions.flatMap(definition => {
    if (definition.unit !== 'deg' || definition.proxy === 'eye' || !definition.views.some(v => v === view)) return []
    const label = geometricLabels[definition.proxy]
    return sidesFor(definition, view).map(side => ({
      label,
      observationId: definition.ids[0], sharedObservationIds: [...definition.ids],
      view, side, proxy: definition.proxy, method: definition.method, unit: definition.unit,
      projection: 'image-plane' as const, validationStatus: 'unvalidated' as const,
      interpretation: 'geometric-proxy' as const,
    }))
  })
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
    const { proxy } = definition
    if (proxy === 'hip-shoulder' || proxy === 'shoulder-ear') {
      const lower = proxy === 'hip-shoulder' ? 'hip' : 'shoulder'
      const upper = proxy === 'hip-shoulder' ? 'shoulder' : 'ear'
      if (side !== 'bilateral') return signedVerticalInclination(size, legs[side][lower], legs[side][upper])
      return signedMidpointInclination(size,
        [legs.left[lower], legs.right[lower]], [legs.left[upper], legs.right[upper]])
    }
    if (proxy === 'hip-knee-ankle' || proxy === 'ankle-knee' || proxy === 'knee-ankle-foot-index') {
      const leg = legs[side === 'left' ? 'left' : 'right']
      if (proxy === 'ankle-knee') return signedVerticalInclination(size, leg.ankle, leg.knee)
      if (proxy === 'knee-ankle-foot-index') return includedImageAngle(size, leg.knee, leg.ankle, leg.footIndex)
      return signedJointDeviation(size, leg.hip, leg.knee, leg.ankle)
    }
    const a = legs.left[proxy]
    const b = legs.right[proxy]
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
