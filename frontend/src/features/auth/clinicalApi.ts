import type { SelfAssessmentConfig } from '../self-assessment/selfAssessment'
import type {
  AssessmentExecution, AssessmentStepResult, ExecutionStatus, PreviousPoseResult,
} from '../assessment/executionState'

export interface ClinicalSession {
  csrf_token: string
  expires_at: string
  email: string
  display_name: string | null
}
export const patientGenders = ['Female', 'Male', 'Non-binary', 'Other', 'Prefer not to say'] as const
export type PatientGender = typeof patientGenders[number]
export interface PatientInput {
  full_name: string
  date_of_birth: string
  gender?: PatientGender | null
  contact_number?: string | null
  height_cm?: number | null
  weight_kg?: number | null
  medical_history?: string | null
  health_issues?: string | null
  pain_level?: string | null
}
export interface ClinicalPatient extends Pick<PatientInput, 'full_name' | 'date_of_birth' | 'gender'> { id: string }
export type PatientRecord = ClinicalPatient & PatientInput
export interface PatientAssessment {
  id: string
  kind: 'full' | 'standing'
  recorded_at: string
  status: 'completed' | 'stopped' | 'recorded' | 'in_progress'
  finalized: boolean
  view: string | null
  side: string | null
}
export interface PatientProfile extends PatientRecord { assessments: PatientAssessment[] }
export interface AssessmentReportSection {
  title: string
  fields: { label: string; value: string }[]
  message: string | null
  groups: AssessmentReportSection[]
}
export interface AssessmentReport {
  assessment_id: string
  kind: PatientAssessment['kind']
  revision: number
  sections: AssessmentReportSection[]
}
export type ComparisonAssessmentRef = Pick<PatientAssessment, 'id' | 'kind'>
export interface ComparisonAssessment extends ComparisonAssessmentRef {
  revision: number
  recorded_at: string
  title: string
}
export interface AssessmentComparison {
  patient_id: string
  patient_name: string
  previous: ComparisonAssessment
  current: ComparisonAssessment
  rows: { parameter: string; previous: string; current: string; difference: string; comparable: boolean }[]
}
interface StandingObservationKey {
  observation_id: string
  side: 'none' | 'left' | 'right'
  provenance: { source: 'browser' | 'clinician'; method: string; method_version: string }
  unit: string | null
}
export interface StandingObservation extends StandingObservationKey {
  quality: 'available' | 'unavailable'
  value: number | null
  label: string | null
  unavailable_reason: string | null
}
export interface SavedStandingAssessment {
  assessment_id: string
  revision: number
  recorded_at: string
  reviewed_by: string | null
  finalized: boolean
  view: 'anterior' | 'lateral' | 'posterior'
  side: StandingObservationKey['side']
  protocol_version: string
  protocol_definition: { observations: (StandingObservationKey & { labels: string[] | null })[] }
  observations: StandingObservation[]
}
export interface PatientSearch {
  query: string
  gender?: PatientGender | 'not_recorded'
  assessments?: 'with' | 'without'
  offset?: number
  limit?: number
}
export interface StandingCapture { id: string; patient_id: string; image_permitted: boolean }

export class ClinicalError extends Error {
  constructor(readonly status: number, readonly signInRestriction?: 'https' | 'origin') {
    super('Clinical service request failed')
  }
}

async function requestResponse(path: string, options: {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; csrf?: string; signal?: AbortSignal
} = {}): Promise<Response> {
  const { method = 'GET', body, csrf, signal } = options
  const headers = new Headers()
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  if (csrf) headers.set('X-CSRF-Token', csrf)
  let response: Response
  try {
    response = await fetch('/api/clinician' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal,
      mode: 'same-origin', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
    })
  } catch {
    throw new ClinicalError(503)
  }
  if (!response.ok) {
    if (path === '/login' && response.status === 403) {
      const detail = (await response.json().catch(() => undefined))?.detail
      if (detail === 'Use HTTPS for clinician access.') throw new ClinicalError(403, 'https')
      if (detail === 'Same-origin request required.') throw new ClinicalError(403, 'origin')
    }
    throw new ClinicalError(response.status)
  }
  return response
}

async function request<T>(path: string, options?: Parameters<typeof requestResponse>[1]): Promise<T> {
  const response = await requestResponse(path, options)
  if (response.status === 204) return undefined as T
  try {
    return await response.json() as T
  } catch {
    throw new ClinicalError(503)
  }
}

async function requestPdf(path: string, signal: AbortSignal) {
  const response = await requestResponse(path, { signal })
  if (response.headers.get('Content-Type') !== 'application/pdf') throw new ClinicalError(503)
  return response.blob()
}

function comparisonQuery(first: ComparisonAssessmentRef, second: ComparisonAssessmentRef) {
  return new URLSearchParams({ first_id: first.id, first_kind: first.kind, second_id: second.id, second_kind: second.kind })
}

function comparisonPath(patientId: string) {
  return '/patients/' + encodeURIComponent(patientId) + '/assessment-comparison'
}

export const clinicalApi = {
  login: (email: string, password: string) =>
    request<ClinicalSession>('/login', { method: 'POST', body: { email, password } }),
  session: (signal: AbortSignal) => request<ClinicalSession>('/session', { signal }),
  logout: (csrf: string) => request<void>('/logout', { method: 'POST', csrf }),
  patients: (signal: AbortSignal) => request<ClinicalPatient[]>('/patients', { signal }),
  patient: (id: string, signal: AbortSignal) =>
    request<PatientRecord>('/patients/' + encodeURIComponent(id), { signal }),
  patientProfile: (id: string, signal: AbortSignal, includeIncomplete = false) =>
    request<PatientProfile>('/patients/' + encodeURIComponent(id) + '?include_assessments=true' +
      (includeIncomplete ? '&include_incomplete=true' : ''), { signal }),
  savedStandingAssessment: (patientId: string, id: string, signal: AbortSignal) => request<SavedStandingAssessment>(
    '/patients/' + encodeURIComponent(patientId) + '/standing-assessments/' + encodeURIComponent(id), { signal },
  ),
  assessmentReport: (id: string, kind: PatientAssessment['kind'] | undefined, signal: AbortSignal) =>
    request<AssessmentReport>('/assessment-reports/' + encodeURIComponent(id) + (kind ? '?kind=' + kind : ''), { signal }),
  assessmentReportPdf: ({ assessment_id, kind, revision }: AssessmentReport, signal: AbortSignal) => {
    const query = new URLSearchParams({ kind, revision: String(revision) })
    return requestPdf('/assessment-reports/' + encodeURIComponent(assessment_id) + '/pdf?' + query, signal)
  },
  comparePatientAssessments: (
    patientId: string, first: ComparisonAssessmentRef, second: ComparisonAssessmentRef, signal: AbortSignal,
  ) => request<AssessmentComparison>(comparisonPath(patientId) + '?' + comparisonQuery(first, second), { signal }),
  assessmentComparisonPdf: ({ patient_id, previous, current }: AssessmentComparison, signal: AbortSignal) => {
    const query = comparisonQuery(previous, current)
    query.set('previous_revision', String(previous.revision))
    query.set('current_revision', String(current.revision))
    return requestPdf(comparisonPath(patient_id) + '/pdf?' + query, signal)
  },
  search: (search: PatientSearch, csrf: string, signal?: AbortSignal) =>
    request<ClinicalPatient[]>('/patients/search', { method: 'POST', body: search, csrf, signal }),
  savePatient: (patient: PatientInput, csrf: string, id?: string, signal?: AbortSignal) => request<PatientRecord>(
    id ? '/patients/' + encodeURIComponent(id) : '/patients',
    { method: id ? 'PUT' : 'POST', body: patient, csrf, signal },
  ),
  selfAssessment: (id: string, category: string, signal: AbortSignal) => request<SelfAssessmentConfig>(
    '/patients/' + encodeURIComponent(id) + '/self-assessment/' + encodeURIComponent(category), { signal },
  ),
  saveSelfAssessment: (id: string, category: string, config: SelfAssessmentConfig, csrf: string) =>
    request<SelfAssessmentConfig>('/patients/' + encodeURIComponent(id) + '/self-assessment/' + encodeURIComponent(category),
      { method: 'PUT', body: config, csrf }),
  startAssessmentExecution: (executionId: string, patientId: string, captureId: string, category: string, csrf: string) =>
    request<AssessmentExecution>('/assessment-executions', {
      method: 'POST', body: {
        execution_id: executionId, patient_id: patientId, capture_id: captureId, category,
      }, csrf,
    }),
  assessmentExecution: (id: string, signal?: AbortSignal) =>
    request<AssessmentExecution>('/assessment-executions/' + encodeURIComponent(id), { signal }),
  previousPoseResult: (patientId: string, assessmentId: string, category: string, signal: AbortSignal) =>
    request<PreviousPoseResult | null>('/assessment-executions/previous?' + new URLSearchParams({
      patient_id: patientId, assessment_id: assessmentId, category,
    }), { signal }),
  saveAssessmentExecution: (
    id: string, revision: number, status: ExecutionStatus, results: readonly AssessmentStepResult[],
    csrf: string, finalized = false, signal?: AbortSignal,
  ) => request<AssessmentExecution>('/assessment-executions/' + encodeURIComponent(id), {
    method: 'PUT', body: { revision, status, results, finalized }, csrf, signal,
  }),
  openAssessmentCapture: (id: string, patientId: string, csrf: string) =>
    request<StandingCapture>('/standing/captures/' + encodeURIComponent(id),
      { method: 'PUT', body: { patient_id: patientId, purpose: 'full-assessment' }, csrf }),
  capture: (id: string, signal?: AbortSignal) =>
    request<StandingCapture>('/standing/captures/' + encodeURIComponent(id), { signal }),
  closeCapture: (id: string, csrf: string) =>
    request<void>('/standing/captures/' + encodeURIComponent(id), { method: 'DELETE', csrf }),
}
