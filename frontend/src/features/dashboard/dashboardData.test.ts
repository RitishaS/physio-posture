import { expect, it } from 'vitest'
import { createDemoData, summarizeDashboard } from './dashboardData'

const noon = new Date(2026, 11, 12, 12)
const data = createDemoData(noon)

it('creates repeatable examples with unique IDs and valid patient references', () => {
  expect(createDemoData(noon)).toEqual(data)
  const patients = new Set(data.patients.map(row => row.id))
  expect(patients.size).toBe(data.patients.length)
  expect(data.patients).toHaveLength(8)
  data.patients.forEach((patient, i) => {
    expect(patient.id).toBe('DEMO-00' + (i + 1))
    expect(patient.fullName).toBeTruthy()
    expect(patient.cameraConsent).toBe('Not recorded')
    expect(patient.imageConsent).toBe('Not recorded')
  })
  expect(new Set(data.assessments.map(row => row.id)).size).toBe(data.assessments.length)
  expect(data.assessments.every(row => patients.has(row.patientId))).toBe(true)
  for (const mode of ['standing', 'sitting']) {
    expect(data.assessments.filter(row => row.mode === mode)).toHaveLength(6)
  }
})

it.each([
  [new Date(2027, 0, 1, 0), 0],
  [new Date(2024, 2, 1, 9, 29), 0],
  [new Date(2024, 2, 1, 9, 30), 1],
  [new Date(2026, 10, 1, 10, 15), 2],
  [noon, 3],
  [new Date(2026, 11, 31, 23, 59), 3],
] as const)('counts local calendar records at %s without future timestamps', (reference, count) => {
  const records = createDemoData(reference)
  expect(records.assessments.every(row => Date.parse(row.assessedAt) <= reference.getTime())).toBe(true)
  expect(summarizeDashboard(records, reference)).toMatchObject({
    totalPatients: 8, totalAssessments: 12, todaysAssessments: count,
  })
})

it('orders a copy by time and limits recent history to five', () => {
  const reversed = [...data.assessments].reverse()
  const result = summarizeDashboard({ ...data, assessments: reversed }, noon)
  expect(result.recentAssessments).toEqual(data.assessments.slice(0, 5))
  expect(reversed[0]).toEqual(data.assessments.at(-1))
})

it('uses the supplied records even for empty or partial data', () => {
  expect(summarizeDashboard({ patients: [], assessments: [] }, noon)).toEqual({
    totalPatients: 0, totalAssessments: 0, todaysAssessments: 0, recentAssessments: [],
  })
  expect(summarizeDashboard({ ...data, assessments: data.assessments.slice(0, 1) }, noon))
    .toMatchObject({ totalPatients: 8, totalAssessments: 1, todaysAssessments: 1 })
})
