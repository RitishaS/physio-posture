import type { PatientAssessment } from '../auth/clinicalApi'
import type { ClinicalWorkspace } from './clinicalWorkspace'

export const emptyFilters = { query: '', kind: '', from: '', to: '' }
export type HistoryFilters = typeof emptyFilters

export function assessmentDetails(data: ClinicalWorkspace, id?: string) {
  const record = data.assessments.find(row => row.id === id)
  if (!record) return
  return { record, patient: data.patients.find(row => row.id === record.patientId) }
}

export function filterHistory(data: ClinicalWorkspace, filters: HistoryFilters) {
  const { query, kind, from, to } = filters
  if (from && to && from > to) return { error: 'From date must be on or before To date.', rows: [] }
  const rows = data.assessments.filter(record => {
    const term = query.trim().normalize().toLowerCase()
    if (term && ![record.patientId, record.patientName].some(value => value.normalize().toLowerCase().includes(term))) {
      return false
    }
    if (kind && record.kind !== kind) return false
    const day = localDate(new Date(record.recorded_at))
    return (!from || day >= from) && (!to || day <= to)
  }).sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at))
    .map(record => ({ record, patient: data.patients.find(patient => patient.id === record.patientId) }))
  return { rows, error: undefined }
}

export function formatRecordedTime(iso: string) {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
}

export function assessmentTypeName(assessment: Pick<PatientAssessment, 'kind' | 'view'>) {
  if (assessment.kind === 'full') return 'Full assessment'
  return assessment.view ? `Standing assessment · ${assessment.view}` : 'Standing assessment'
}

export function assessmentStatusName(assessment: Pick<PatientAssessment, 'status' | 'finalized'>) {
  const status = assessment.status === 'recorded' ? 'Recorded' :
    assessment.status === 'completed' ? 'Completed' : 'Stopped'
  return assessment.finalized ? `${status} · Reviewed` : `${status} · Not reviewed`
}

function localDate(date: Date) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
}
