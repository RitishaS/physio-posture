import { expect, it } from 'vitest'
import { ageAt } from './patientData'

it('calculates completed years on the local calendar', () => {
  const today = new Date(2026, 1, 28)
  expect(ageAt('2000-02-28', today)).toBe(26)
  expect(ageAt('2000-02-29', today)).toBe(25)
  expect(ageAt('2000-02-29', new Date(2026, 2, 1))).toBe(26)
  expect(ageAt('2026-02-28', today)).toBe(0)
  expect(ageAt('2025-12-31', new Date(2026, 0, 1))).toBe(0)
  for (const date of ['2025-02-29', '2026-03-01', '0000-01-01', 'bad']) expect(ageAt(date, today)).toBeUndefined()
})
