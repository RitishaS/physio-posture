import { describe, expect, it } from 'vitest'
import { createDemoData } from '../dashboard/dashboardData'
import { assessmentDetails, emptyFilters, filterHistory, type HistoryFilters } from './assessmentHistory'

const data = createDemoData(new Date(2026, 11, 14, 14))
function matches(filters: Partial<HistoryFilters>) {
  return filterHistory(data, { ...emptyFilters, ...filters }).rows.map(row => row.record.id)
}

describe('Assessment history', () => {
  it('sorts a copy newest first without altering records', () => {
    const shuffled = { ...data, assessments: [...data.assessments].reverse() }
    const before = structuredClone(shuffled)
    expect(filterHistory(shuffled, emptyFilters).rows.map(row => row.record)).toEqual(data.assessments)
    expect(shuffled).toEqual(before)
    expect(matches({})).toHaveLength(12)
    for (const mode of ['standing', 'sitting']) expect(matches({ mode })).toHaveLength(6)
  })

  it('combines patient, mode and local calendar bounds', () => {
    expect(matches({ query: ' ASHA ' })).toEqual(['EXAMPLE-6', 'EXAMPLE-12'])
    expect(matches({ query: 'demo-001', mode: 'sitting', from: '2026-12-12', to: '2026-12-12' })).toEqual(['EXAMPLE-6'])
    expect(matches({ query: 'demo-001', mode: 'standing', from: '2026-12-08' })).toEqual([])
    expect(matches({ to: '2026-12-07' })).toEqual(['EXAMPLE-12'])
  })

  it('includes local midnight through the last millisecond of the same day', () => {
    const assessments = [-1, 0, 86399999, 86400000].map((ms, index) => ({
      ...data.assessments[index], assessedAt: new Date(2026, 11, 10, 0, 0, 0, ms).toISOString(),
    }))
    const { rows } = filterHistory({ ...data, assessments }, { ...emptyFilters, from: '2026-12-10', to: '2026-12-10' })
    expect(rows.map(row => row.record.id)).toEqual(['EXAMPLE-3', 'EXAMPLE-2'])
  })

  it('reports a reversed range separately from no matches', () => {
    const result = filterHistory(data, { ...emptyFilters, from: '2026-12-11', to: '2026-12-10' })
    expect(result.error).toBeTruthy()
    expect(result.rows).toEqual([])
    expect(filterHistory(data, { ...emptyFilters, query: 'missing' }).error).toBeUndefined()
  })

  it('resolves the exact record and never substitutes an unrelated patient', () => {
    expect(assessmentDetails(data, 'EXAMPLE-1')?.patient?.id).toBe('DEMO-008')
    expect(assessmentDetails(data, 'EXAMPLE-100')).toBeUndefined()
    expect(assessmentDetails(data)).toBeUndefined()
    expect(assessmentDetails({ ...data, patients: [] }, 'EXAMPLE-1')?.patient).toBeUndefined()
  })
})
