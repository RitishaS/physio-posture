import { useEffect, useState } from 'react'
import {
  clinicalApi, ClinicalError, type ClinicalPatient, type PatientAssessment, type PatientProfile, type SavedStandingAssessment,
} from '../auth/clinicalApi'
import type { AssessmentExecution } from './executionState'

const pageSize = 51
const profileConcurrency = 8

export interface ClinicalAssessmentRecord extends PatientAssessment {
  patientId: string
  patientName: string
}

export interface ClinicalWorkspace {
  patients: PatientProfile[]
  assessments: ClinicalAssessmentRecord[]
}

export async function loadClinicalWorkspace(signal: AbortSignal, includeIncomplete = false): Promise<ClinicalWorkspace> {
  const session = await clinicalApi.session(signal)
  const summaries: ClinicalPatient[] = []
  for (let offset = 0; ; offset += pageSize) {
    const page = await clinicalApi.search({ query: '', offset, limit: pageSize }, session.csrf_token, signal)
    summaries.push(...page)
    if (page.length < pageSize) break
  }

  const patients: PatientProfile[] = []
  for (let offset = 0; offset < summaries.length; offset += profileConcurrency) {
    const batch = await Promise.all(summaries.slice(offset, offset + profileConcurrency).map(patient =>
      clinicalApi.patientProfile(patient.id, signal, includeIncomplete)))
    patients.push(...batch)
  }
  const assessments = patients.flatMap(patient => patient.assessments.map(assessment => ({
    ...assessment,
    patientId: patient.id,
    patientName: patient.full_name,
  })))
  return { patients, assessments }
}

export function summarizeClinicalWorkspace(data: ClinicalWorkspace, reference: Date) {
  const today = reference.toDateString()
  const assessments = [...data.assessments].sort((a, b) =>
    Date.parse(b.recorded_at) - Date.parse(a.recorded_at))
  return {
    totalPatients: data.patients.length,
    totalAssessments: assessments.length,
    todaysAssessments: assessments.filter(row => new Date(row.recorded_at).toDateString() === today).length,
    recentAssessments: assessments.slice(0, 5),
  }
}

export function useClinicalWorkspace(includeIncomplete = false) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{
    data?: ClinicalWorkspace
    error?: number
    loading: boolean
  }>({ loading: true })

  useEffect(() => {
    const request = new AbortController()
    setState({ loading: true })
    void loadClinicalWorkspace(request.signal, includeIncomplete).then(data => {
      if (!request.signal.aborted) setState({ data, loading: false })
    }).catch(error => {
      if (!request.signal.aborted) setState({
        error: error instanceof ClinicalError ? error.status : 503,
        loading: false,
      })
    })
    return () => request.abort()
  }, [attempt, includeIncomplete])

  return { ...state, retry: () => setAttempt(value => value + 1) }
}

export type SavedAssessment = { kind: 'full'; data: AssessmentExecution } | { kind: 'standing'; data: SavedStandingAssessment }

export function useSavedAssessment(record?: ClinicalAssessmentRecord) {
  const { id, kind, patientId } = record ?? {}
  const key = `${patientId}:${kind}:${id}`
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ key: string; data?: SavedAssessment; error?: number }>()

  useEffect(() => {
    if (!id || !kind || !patientId) return
    const request = new AbortController()
    const load: Promise<SavedAssessment> = kind === 'full'
      ? clinicalApi.assessmentExecution(id, request.signal).then(data => ({ kind, data }))
      : clinicalApi.savedStandingAssessment(patientId, id, request.signal).then(data => ({ kind, data }))
    void load.then(data => {
      if (!request.signal.aborted) setState({ key, data })
    }).catch(error => {
      if (!request.signal.aborted) setState({ key, error: error instanceof ClinicalError ? error.status : 503 })
    })
    return () => request.abort()
  }, [id, kind, patientId, key, attempt])

  const current = state?.key === key ? state : undefined
  return {
    data: current?.data,
    error: current?.error,
    loading: !current && Boolean(id && kind && patientId),
    reload: () => {
      setState(undefined)
      setAttempt(value => value + 1)
    },
    update: (data: SavedAssessment) => setState({ key, data }),
  }
}

export function useClinicalAssessmentExecution(id?: string, kind?: PatientAssessment['kind']) {
  const [state, setState] = useState<{
    data?: AssessmentExecution
    error?: number
    loading: boolean
  }>({ loading: Boolean(id && kind === 'full') })

  useEffect(() => {
    if (!id || kind !== 'full') {
      setState({ loading: false })
      return
    }
    const request = new AbortController()
    setState({ loading: true })
    void clinicalApi.assessmentExecution(id, request.signal).then(data => {
      if (!request.signal.aborted) setState({ data, loading: false })
    }).catch(error => {
      if (!request.signal.aborted) setState({
        error: error instanceof ClinicalError ? error.status : 503,
        loading: false,
      })
    })
    return () => request.abort()
  }, [id, kind])

  return state
}
