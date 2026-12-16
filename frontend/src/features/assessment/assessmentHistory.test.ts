import { describe, expect, it } from 'vitest'
import type { PatientProfile } from '../auth/clinicalApi'
import type { ClinicalWorkspace } from './clinicalWorkspace'
import {
  assessmentDetails, assessmentStatusName, assessmentTypeName, emptyFilters, filterHistory,
  formatRecordedTime, type HistoryFilters,
} from './assessmentHistory'

const patients: PatientProfile[] = [
  { id: 'patient-1', full_name: 'Asha Mehta', date_of_birth: '1992-04-12', gender: 'Female', assessments: [] },
  { id: 'patient-2', full_name: 'Rohan Das', date_of_birth: '1984-09-23', gender: 'Male', assessments: [] },
]
const date = (day: number, hour = 12) => new Date(2026, 11, day, hour).toISOString()
const records: ClinicalWorkspace = {
  patients,
  assessments: [
    { id: 'full-1', patientId: 'patient-1', patientName: 'Asha Mehta', kind: 'full',
      recorded_at: date(10), status: 'completed', finalized: true, view: null, side: null },
    { id: 'standing-1', patientId: 'patient-2', patientName: 'Rohan Das', kind: 'standing',
      recorded_at: date(10, 10), status: 'recorded', finalized: false, view: 'front', side: null },
    { id: 'full-2', patientId: 'patient-1', patientName: 'Asha Mehta', kind: 'full',
      recorded_at: date(12), status: 'stopped', finalized: false, view: null, side: null },
  ],
}

function matches(filters: Partial<HistoryFilters>) {
  return filterHistory(records, { ...emptyFilters, ...filters }).rows.map(row => row.record.id)
}

describe('Clinical assessment history', () => {
  it('sorts the actual records newest first without mutating API data', () => {
    const shuffled = { ...records, assessments: [...records.assessments].reverse() }
    const before = structuredClone(shuffled)
    expect(filterHistory(shuffled, emptyFilters).rows.map(row => row.record.id))
      .toEqual(['full-2', 'full-1', 'standing-1'])
    expect(shuffled).toEqual(before)
  })

  it('filters patient, assessment kind and local calendar dates together', () => {
    expect(matches({ query: ' ASHA ' })).toEqual(['full-2', 'full-1'])
    expect(matches({ query: 'PATIENT-2', kind: 'standing' })).toEqual(['standing-1'])
    expect(matches({ kind: 'full', from: '2026-12-10', to: '2026-12-10' })).toEqual(['full-1'])
    expect(matches({ query: 'missing' })).toEqual([])
  })

  it('keeps reversed ranges distinct from empty results', () => {
    const result = filterHistory(records, { ...emptyFilters, from: '2026-12-11', to: '2026-12-10' })
    expect(result.error).toContain('on or before')
    expect(result.rows).toEqual([])
    expect(filterHistory(records, { ...emptyFilters, query: 'missing' }).error).toBeUndefined()
  })

  it('resolves exact records and reports their stored kind and review state', () => {
    expect(assessmentDetails(records, 'full-1')?.patient?.id).toBe('patient-1')
    expect(assessmentDetails(records, 'missing')).toBeUndefined()
    expect(assessmentTypeName(records.assessments[1])).toBe('Standing assessment · front')
    expect(assessmentStatusName(records.assessments[0])).toBe('Completed · Reviewed')
    expect(formatRecordedTime(records.assessments[0].recorded_at)).toBeTruthy()
  })
})
