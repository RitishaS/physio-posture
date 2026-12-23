import type { FrameSize } from './geometry'
import { measureStandingObservations, standingDefinitions, type StandingObservationResult, type StandingView } from './observations'

export interface StandingTemporalConfig {
  readonly windowMs: number
  readonly maxFrames: number
  readonly minValidSamples: number
}

export interface StandingTemporalSession {
  readonly sessionId: string
  readonly frameSize: FrameSize
}

export type StandingMeasurementKey = Readonly<Pick<StandingObservationResult,
  'observationId' | 'view' | 'side' | 'method' | 'unit' | 'projection' | 'proxy'>>

type MeasurementKey = { readonly [K in keyof StandingMeasurementKey]: string }
type Observation<Key extends MeasurementKey> = Key & {
  validationStatus: 'unvalidated'
  availability: 'available' | 'unavailable'
  value: number | null
}

interface MeasurementFrame<Key extends MeasurementKey, View extends string> extends StandingTemporalSession {
  readonly generation: symbol
  readonly frameId: number
  readonly timestampMs: number
  readonly view: View
  readonly observations: readonly Observation<Key>[]
}

export type StandingObservationFrame = MeasurementFrame<StandingMeasurementKey, StandingView>

export interface StandingTemporalStatistics {
  readonly median: number
  readonly minimum: number
  readonly maximum: number
  readonly medianAbsoluteDeviation: number
}

type TemporalResult<Key extends MeasurementKey> = {
  readonly key: Key
  readonly sharedObservationIds: readonly Key['observationId'][]
  readonly validationStatus: 'unvalidated'
  readonly validSampleCount: number
  readonly totalSampleCount: number
  readonly validSampleProportion: number | null
  readonly firstTimestampMs: number | null
  readonly lastTimestampMs: number | null
} & (
  | { availability: 'available'; reason: null; statistics: StandingTemporalStatistics }
  | { availability: 'unavailable'; reason: 'no-samples' | 'no-valid-samples' | 'insufficient-valid-samples'
      | 'non-finite-calculation' | 'ambiguous-angular-span'; statistics: null }
)

export type StandingTemporalResult = TemporalResult<StandingMeasurementKey>

export type FrameAcceptance =
  | { accepted: true; evictedFrames: number }
  | { accepted: false; reason: 'session-mismatch' | 'image-dimensions-mismatch' | 'invalid-image-dimensions'
      | 'invalid-frame-id' | 'invalid-timestamp' | 'duplicate-frame' | 'out-of-order-frame' | 'stale-frame'
      | 'incompatible-observation' | 'conflicting-observations' }

interface MeasurementTemporalAggregator<Key extends MeasurementKey, View extends string> {
  /** Capture this token when acquiring a frame, before any asynchronous processing. */
  readonly generation: symbol
  addFrame(frame: MeasurementFrame<Key, View>): FrameAcceptance
  snapshot(nowMs: number): readonly TemporalResult<Key>[]
  reset(session: StandingTemporalSession): void
}

export type StandingTemporalAggregator = MeasurementTemporalAggregator<StandingMeasurementKey, StandingView>

interface Channel<Key extends MeasurementKey> {
  key: Key
  ids: readonly Key['observationId'][]
}

function identity(k: MeasurementKey) {
  return JSON.stringify([k.observationId, k.view, k.side, k.method, k.unit, k.projection, k.proxy])
}

// Ask the existing engine for its complete view/side layout with no detected pose.
// Only metadata is used. No anatomical rules or specific IDs are repeated here.
function catalogue() {
  const channels = new Map<string, Channel<StandingMeasurementKey>>()
  const views = new Set(standingDefinitions.flatMap(definition => [...definition.views]))
  for (const view of views) {
    for (const row of measureStandingObservations(view, undefined, undefined)) {
      const ids = standingDefinitions.find(d => d.ids.some(id => id === row.observationId))!.ids
      const { side, method, unit, projection, proxy } = row
      const key = { observationId: ids[0], view, side, method, unit, projection, proxy }
      const id = identity(key)
      if (!channels.has(id)) channels.set(id, { key, ids })
    }
  }
  return [...channels.values()]
}

interface SampleFrame<Key extends MeasurementKey> {
  timestampMs: number
  view: string
  values: Map<Channel<Key>, number>
}

function median(sorted: number[]) {
  const i = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return sorted[i]
  const a = sorted[i - 1]
  const b = sorted[i]
  const sum = a + b
  return Number.isFinite(sum) ? sum / 2 : a / 2 + b / 2
}

// Binary64 spacing at 180 degrees is 2^(7-52). Allow four such steps for
// rounding in two atan2-to-degree conversions and the final subtraction.
// This guard affects only the comparison, never the stored measurements.
const halfTurnRoundoff = 4 * 2 ** -45

function summarize<Key extends MeasurementKey>(channel: Channel<Key>, frames: SampleFrame<Key>[], minimum: number): TemporalResult<Key> {
  const applicable = frames.filter(frame => frame.view === channel.key.view)
  const values = applicable.flatMap(frame => frame.values.get(channel) ?? []).sort((a, b) => a - b)
  const counts = {
    key: { ...channel.key },
    sharedObservationIds: [...channel.ids],
    validationStatus: 'unvalidated' as const,
    validSampleCount: values.length,
    totalSampleCount: applicable.length,
    validSampleProportion: applicable.length ? values.length / applicable.length : null,
    firstTimestampMs: applicable[0]?.timestampMs ?? null,
    lastTimestampMs: applicable.at(-1)?.timestampMs ?? null,
  }
  if (values.length < minimum) {
    const reason = !applicable.length ? 'no-samples' : !values.length ? 'no-valid-samples' : 'insufficient-valid-samples'
    return { ...counts, availability: 'unavailable', reason, statistics: null }
  }
  // Directed angles wrap at +/-180. Only publish linear summaries inside
  // one unambiguous half-turn. Retain every sample and its count until expiry.
  // Included angles and horizontal inclinations have distinct, bounded endpoints.
  const directed = channel.key.method === 'signed-vertical-inclination' ||
    channel.key.method === 'signed-joint-deviation'
  if (directed && values[values.length - 1] - values[0] >= 180 - halfTurnRoundoff) {
    return { ...counts, availability: 'unavailable', reason: 'ambiguous-angular-span', statistics: null }
  }
  const center = median(values)
  const mad = median(values.map(value => Math.abs(value - center)).sort((a, b) => a - b))
  if (!Number.isFinite(mad)) {
    return { ...counts, availability: 'unavailable', reason: 'non-finite-calculation', statistics: null }
  }
  return { ...counts, availability: 'available', reason: null, statistics: {
    median: center, minimum: values[0], maximum: values[values.length - 1], medianAbsoluteDeviation: mad,
  } }
}

function validSize(size: FrameSize) {
  return [size.width, size.height].every(n => Number.isFinite(n) && n > 0)
}

function checkedSession({ sessionId, frameSize }: StandingTemporalSession) {
  if (!sessionId.trim() || !validSize(frameSize)) throw new RangeError('Invalid temporal session')
  return { sessionId, frameSize: { ...frameSize } }
}

export function createStandingTemporalAggregator(
  config: StandingTemporalConfig, initial: StandingTemporalSession,
): StandingTemporalAggregator {
  return createMeasurementTemporalAggregator<StandingMeasurementKey, StandingView>(config, initial, catalogue())
}

/**
 * Submit one complete view per distinct frame (including empty detections).
 * Use one monotonic millisecond clock. Never re-tag delayed frames on delivery.
 * The inclusive time window and frame capacity apply across all views.
 * Each snapshot reports all channels, including views with no retained frames.
 */
export function createMeasurementTemporalAggregator<Key extends MeasurementKey, View extends string = Key['view']>(
  { windowMs, maxFrames, minValidSamples }: StandingTemporalConfig,
  initial: StandingTemporalSession,
  channels: readonly Channel<Key>[],
): MeasurementTemporalAggregator<Key, View> {
  if (!Number.isFinite(windowMs) || windowMs <= 0 || !Number.isSafeInteger(maxFrames) || maxFrames < 1 ||
      !Number.isSafeInteger(minValidSamples) || minValidSamples < 1 || minValidSamples > maxFrames) {
    throw new RangeError('Invalid temporal aggregation parameters')
  }
  const lookup = new Map<string, Channel<Key>>()
  const views = new Set(channels.map(({ key }) => key.view))
  for (const channel of channels) {
    for (const observationId of channel.ids) lookup.set(identity({ ...channel.key, observationId }), channel)
  }
  let session = checkedSession(initial)
  let generation = Symbol()
  const frames: SampleFrame<Key>[] = []
  let lastId = -1
  let lastTime = -1
  let clock = 0

  // Compute the inclusive deadline from the sample, avoiding cancellation
  // when reconstructing fractional timestamps from the current clock.
  function expired(timestampMs: number) {
    return clock > timestampMs + windowMs
  }

  function expire(now: number) {
    clock = now
    let count = 0
    while (count < frames.length && expired(frames[count].timestampMs)) count++
    frames.splice(0, count)
    return count
  }

  return {
    get generation() { return generation },
    addFrame({ sessionId, generation: token, frameSize, frameId, timestampMs, view, observations }) {
      if (sessionId !== session.sessionId || token !== generation) return { accepted: false, reason: 'session-mismatch' }
      if (!validSize(frameSize)) return { accepted: false, reason: 'invalid-image-dimensions' }
      if (frameSize.width !== session.frameSize.width || frameSize.height !== session.frameSize.height) {
        return { accepted: false, reason: 'image-dimensions-mismatch' }
      }
      if (!Number.isSafeInteger(frameId) || frameId < 0) return { accepted: false, reason: 'invalid-frame-id' }
      if (!Number.isFinite(timestampMs) || timestampMs < 0) return { accepted: false, reason: 'invalid-timestamp' }
      if (frameId === lastId || timestampMs === lastTime) return { accepted: false, reason: 'duplicate-frame' }
      if (expired(timestampMs)) return { accepted: false, reason: 'stale-frame' }
      if (frameId < lastId || timestampMs < lastTime) return { accepted: false, reason: 'out-of-order-frame' }
      if (!views.has(view)) return { accepted: false, reason: 'incompatible-observation' }

      // Stage the entire frame before advancing time. A finite reading can fill a
      // missing alias. Different finite values reject the frame in either order.
      const values = new Map<Channel<Key>, number>()
      for (const observation of observations) {
        const channel = lookup.get(identity(observation))
        if (!channel || observation.view !== view || observation.validationStatus !== 'unvalidated') {
          return { accepted: false, reason: 'incompatible-observation' }
        }
        if (observation.availability !== 'available' || observation.value === null || !Number.isFinite(observation.value)) continue
        if (values.has(channel) && values.get(channel) !== observation.value) {
          return { accepted: false, reason: 'conflicting-observations' }
        }
        values.set(channel, observation.value)
      }
      let evictedFrames = expire(Math.max(clock, timestampMs))
      if (frames.length === maxFrames) {
        frames.shift()
        evictedFrames++
      }
      frames.push({ view, timestampMs, values })
      lastTime = timestampMs
      lastId = frameId
      return { accepted: true, evictedFrames }
    },
    snapshot(nowMs) {
      if (!Number.isFinite(nowMs) || nowMs < clock) throw new RangeError('Invalid or decreasing snapshot time')
      expire(nowMs)
      return channels.map(channel => summarize(channel, frames, minValidSamples))
    },
    reset(next) {
      if (next.sessionId === session.sessionId) throw new RangeError('Reset requires a new session ID')
      session = checkedSession(next)
      generation = Symbol()
      frames.length = 0
      lastId = lastTime = -1
      clock = 0
    },
  }
}
