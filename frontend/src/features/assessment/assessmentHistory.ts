import type { DashboardData } from '../dashboard/dashboardData'
import { localDate, searchPatients } from '../patients/patientData'

export const emptyFilters = { query: '', mode: '', from: '', to: '' }
export type HistoryFilters = typeof emptyFilters

export function assessmentDetails(data: DashboardData, id?: string) {
  const record = data.assessments.find(row => row.id === id)
  if (!record) return
  return { record, patient: data.patients.find(row => row.id === record.patientId) }
}

export function filterHistory(data: DashboardData, filters: HistoryFilters) {
  const { query, mode, from, to } = filters
  if (from && to && from > to) return { error: 'From date must be on or before To date.', rows: [] }
  const patients = new Map(searchPatients(data.patients, query).map(patient => [patient.id, patient]))
  const rows = data.assessments.filter(record => {
    if (query.trim() && !patients.has(record.patientId)) return false
    if (mode && record.mode !== mode) return false
    const day = localDate(new Date(record.assessedAt))
    return (!from || day >= from) && (!to || day <= to)
  }).sort((a, b) => Date.parse(b.assessedAt) - Date.parse(a.assessedAt))
    .map(record => ({ record, patient: patients.get(record.patientId) }))
  return { rows, error: undefined }
}

export function formatRecordedTime(iso: string) {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
}
