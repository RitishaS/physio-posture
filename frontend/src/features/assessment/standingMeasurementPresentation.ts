import manifest from '../../../../backend/app/schemas/standing_measurements_v1.json'
import type { StandingView } from '../../../../shared/standing/observations'
import type { SavedChannel } from './standingPersistence'

// Round the stored binary64 value to nearest, ties away from zero.
export function decimal(value: number) {
  const rounded = value.toFixed(1)
  return rounded === '-0.0' ? '0.0' : rounded
}

export function channelLabel(view: StandingView, row: SavedChannel) {
  const label = manifest[view].find(item => item.observation_id === row.observation_id &&
    item.side === row.side)?.label ?? row.proxy
  return label + ' (' + row.side + ') · ' + row.shared_observation_ids.join('/')
}

export function savedReading(row: SavedChannel) {
  return row.value === null ? 'Unavailable — ' + row.unavailable_reason?.replaceAll('-', ' ') : decimal(row.value) + '°'
}
