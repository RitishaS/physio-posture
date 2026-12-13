import { expect, it } from 'vitest'
import { ageAt, demoPatients, historyFor, nextNumber, searchPatients } from './patientData'
import { createDemoData } from '../dashboard/dashboardData'

const patients = demoPatients()
it('allocates above existing numbers including gaps and four-digit IDs', () => {
  expect(nextNumber(patients)).toBe(9)
  expect(nextNumber([])).toBe(1)
  expect(nextNumber([{ ...patients[0], id: 'DEMO-1000' }, patients[1]])).toBe(1001)
})
it('matches part of a name or ID and ignores whitespace and case', () => {
  expect(searchPatients(patients, ' asHA ')).toEqual([patients[0]])
  expect(searchPatients(patients, 'demo-002')).toEqual([patients[1]])
  expect(searchPatients(patients, '')).toEqual(patients)
  expect(searchPatients(patients, 'missing')).toEqual([])
})
it('calculates completed years on the local calendar', () => {
  const today = new Date(2026, 1, 28)
  expect(ageAt('2000-02-28', today)).toBe(26)
  expect(ageAt('2000-02-29', today)).toBe(25)
  expect(ageAt('2000-02-29', new Date(2026, 2, 1))).toBe(26)
  expect(ageAt('2026-02-28', today)).toBe(0)
  expect(ageAt('2025-12-31', new Date(2026, 0, 1))).toBe(0)
  for (const date of ['2025-02-29', '2026-03-01', '0000-01-01', 'bad']) expect(ageAt(date, today)).toBeUndefined()
})
it('selects only the requested history, newest first', () => {
  const { assessments } = createDemoData(new Date(2026, 0, 1, 15))
  expect(historyFor([...assessments].reverse(), 'DEMO-001')).toEqual([assessments[5], assessments[11]])
  expect(historyFor(assessments, 'DEMO-009')).toEqual([])
})
