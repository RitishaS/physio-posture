import type { PatientAssessment } from '../auth/clinicalApi'
import type { ClinicalAssessmentRecord, ClinicalWorkspace } from './clinicalWorkspace'

export const emptyFilters = { query: '', kind: '', status: '', from: '', to: '' }
export type HistoryFilters = typeof emptyFilters
export const historyStatuses = { completed: 'Completed', incomplete: 'Incomplete', 'pending-review': 'Pending review' }

export function assessmentDetails(data: ClinicalWorkspace, id?: string) {
  const record = data.assessments.find(row => row.id === id)
  if (!record) return
  return { record, patient: data.patients.find(row => row.id === record.patientId) }
}

export function filterHistory(data: ClinicalWorkspace, filters: HistoryFilters) {
  const { query, kind, status, from, to } = filters
  const term = query.trim().normalize().toLowerCase()
  if (from && to && from > to) return { error: 'From date must be on or before To date.', rows: [] }
  const rows = data.assessments.filter(record => {
    if (term && ![record.patientId, record.patientName].some(value => value.normalize().toLowerCase().includes(term))) {
      return false
    }
    if (kind && record.kind !== kind) return false
    if (status && historyStatus(record) !== status) return false
    const day = localDate(new Date(record.recorded_at))
    return (!from || day >= from) && (!to || day <= to)
  }).sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at))
    .map(record => ({ record, patient: data.patients.find(patient => patient.id === record.patientId) }))
  return { rows, error: undefined }
}

export function formatRecordedTime(iso: string) {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium' })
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

export function historyStatus(assessment: Pick<PatientAssessment, 'status' | 'finalized'>): keyof typeof historyStatuses {
  if (assessment.status === 'stopped' || assessment.status === 'in_progress') return 'incomplete'
  return assessment.finalized ? 'completed' : 'pending-review'
}

export function earlierAssessments(records: readonly ClinicalAssessmentRecord[], current: ClinicalAssessmentRecord) {
  const currentDate = Date.parse(current.recorded_at)
  return records.filter(record => record.id !== current.id && record.patientId === current.patientId &&
    record.kind === current.kind && Date.parse(record.recorded_at) < currentDate &&
    (record.kind === 'full' || (record.view === current.view && record.side === current.side)))
    .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at))
}

function localDate(date: Date) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
}
