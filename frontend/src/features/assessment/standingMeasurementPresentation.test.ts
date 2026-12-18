import { it, expect, vi } from 'vitest'
import { channelLabel, decimal, savedReading } from './standingMeasurementPresentation'
import { standingSnapshot } from './standingPersistence'

it('pins v1 labels across every saved view independently of the live catalogue', () => {
  const knee = 'Knee deviation'
  const lines = ['Shoulder-line inclination', 'Hip-line inclination']
  const trunk = ['Trunk inclination', 'Ear-to-shoulder inclination']
  const leg = 'Lower-leg inclination'
  const lateral = [knee, ...trunk, leg, 'Ankle included angle']
  const expected = {
    anterior: [...lines, knee, knee, ...trunk, leg, leg],
    posterior: [knee, knee, ...lines, ...trunk, leg, leg],
    'left-lateral': lateral,
    'right-lateral': lateral,
  }
  for (const view of Object.keys(expected) as (keyof typeof expected)[]) {
    const saved = standingSnapshot('execution', 1, 0, view, 100, [], [])
    expect(saved.measurements.map(row => channelLabel(view, row).split(' (')[0])).toEqual(expected[view])
  }
})

it.each([[0, '0.0'], [-0, '0.0'], [-.01, '0.0'], [1.25, '1.3'], [-3.25, '-3.3'], [2.55, '2.5']] as const)(
  'formats %s with binary64 ties away from zero', (value, expected) => expect(decimal(value)).toBe(expected))

it('separates attempted unavailable from a measured zero', () => {
  const row = standingSnapshot('execution', 1, 0, 'anterior', 1000, [], []).measurements[0]
  expect(savedReading(row)).toBe('Unavailable — no samples')
  expect(savedReading({ ...row, value: 0, availability: 'available', unavailable_reason: null })).toBe('0.0°')
})

vi.mock('../../../../shared/standing/observations', () => ({
  standingDisplayCatalogue: () => [{ observationId: 'L10', side: 'left', label: 'Future renamed channel' }],
}))

it('reads the historical label and aliases independently of future live labels', () => {
  const saved = standingSnapshot('execution', 1, 0, 'left-lateral', 100, [], [])
  expect(channelLabel(saved.view, saved.measurements[0])).toBe('Knee deviation (left) · L10/L11')
  expect(JSON.stringify(saved)).not.toContain('label')
})
