import manifest from '../../../../backend/app/schemas/standing_measurements_v1.json'
import type { StandingView } from '../../../../shared/standing/observations'
import type { StandingTemporalResult } from '../../../../shared/standing/temporal'

export const aggregation = {
  method: 'median', window_ms: 2000, max_frames: 120, min_valid_samples: 5,
} as const

export function standingSnapshot(execution_id: string, sequence: number, attempt: number, view: StandingView,
  deadline: number, results: readonly StandingTemporalResult[], available: readonly boolean[],
  empty: 'no-samples' | 'pose-lost' | 'invalidated' = 'no-samples') {
  const measurements = manifest[view].map((channel, i) => {
    const sample = results.find(({ key }) => key.view === view && key.side === channel.side &&
      key.observationId === channel.observation_id && key.method === channel.method &&
      key.unit === channel.unit && key.proxy === channel.proxy && key.projection === 'image-plane')
    const total = sample?.totalSampleCount ?? 0
    const stats = available[i] && sample && sample.validSampleCount >= aggregation.min_valid_samples
      ? sample.statistics : null
    const last = sample?.lastTimestampMs
    return {
      observation_id: channel.observation_id, shared_observation_ids: [...channel.shared_observation_ids],
      side: channel.side, proxy: channel.proxy, method: channel.method, unit: channel.unit,
      availability: stats ? 'available' : 'unavailable',
      value: stats?.median ?? null,
      unavailable_reason: stats ? null : !total ? empty : sample?.reason ?? 'channel-withdrawn',
      quality: {
        valid_samples: sample?.validSampleCount ?? 0, total_samples: total,
        sample_span_ms: last == null ? 0 : last - (sample?.firstTimestampMs ?? last),
        last_sample_age_ms: last == null ? null : deadline - last,
        minimum: stats?.minimum ?? null, maximum: stats?.maximum ?? null,
        median_absolute_deviation: stats?.medianAbsoluteDeviation ?? null,
      },
    }
  })
  return {
    schema_version: 1, definition_version: 'standing-image-plane-v1',
    capture_policy_version: 'hold-end-window-v1', execution_id, sequence, view, attempt, aggregation,
    projection: 'image-plane', interpretation: 'geometric-proxy', validation_status: 'unvalidated', measurements,
  }
}

export type StandingSnapshot = ReturnType<typeof standingSnapshot>
export type SavedChannel = StandingSnapshot['measurements'][number]

// Only a compatible writer may request destruction of an existing snapshot.
// The server rechecks this acknowledgement and its own patient allowlist.
export function standingRetake(snapshot: StandingSnapshot | undefined, enabled: boolean) {
  if (!snapshot) return {}
  if (!enabled || snapshot.schema_version !== 1 || snapshot.definition_version !== 'standing-image-plane-v1' ||
      snapshot.capture_policy_version !== 'hold-end-window-v1') return null
  return { retake_standing_schema_version: 1 as const }
}
