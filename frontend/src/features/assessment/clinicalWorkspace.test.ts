import { afterEach, expect, it, vi } from 'vitest'
import {
  loadClinicalWorkspace, summarizeClinicalWorkspace, type ClinicalWorkspace,
} from './clinicalWorkspace'

afterEach(() => vi.unstubAllGlobals())

it('loads patients and their saved assessments from the clinician API', async () => {
  const patient = {
    id: 'patient-1', full_name: 'Actual Patient', date_of_birth: '1990-01-02', gender: 'Female',
  }
  const assessment = {
    id: 'execution-1', kind: 'full', recorded_at: '2026-12-16T08:30:00Z',
    status: 'completed', finalized: true, view: null, side: null,
  }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({
      csrf_token: 'csrf-token', expires_at: '2026-12-16T10:00:00Z', email: 'doctor@example.test',
      display_name: null,
    }))
    .mockResolvedValueOnce(Response.json([patient]))
    .mockResolvedValueOnce(Response.json({ ...patient, assessments: [assessment] }))
  vi.stubGlobal('fetch', fetch)

  const data = await loadClinicalWorkspace(new AbortController().signal)

  expect(data.patients).toEqual([{ ...patient, assessments: [assessment] }])
  expect(data.assessments).toEqual([{ ...assessment, patientId: patient.id, patientName: patient.full_name }])
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/clinician/session',
    '/api/clinician/patients/search',
    '/api/clinician/patients/patient-1?include_assessments=true',
  ])
  expect(fetch.mock.calls[1][1].body).toBe(JSON.stringify({ query: '', offset: 0, limit: 51 }))
  expect(fetch.mock.calls[1][1].headers.get('X-CSRF-Token')).toBe('csrf-token')
})

it('summarizes only the loaded clinical records and sorts recent assessments', () => {
  const reference = new Date(2026, 11, 16, 12)
  const data: ClinicalWorkspace = {
    patients: [
      { id: 'patient-1', full_name: 'Patient One', date_of_birth: '1990-01-01', assessments: [] },
      { id: 'patient-2', full_name: 'Patient Two', date_of_birth: '1991-01-01', assessments: [] },
    ],
    assessments: [
      { id: 'older', patientId: 'patient-1', patientName: 'Patient One', kind: 'full',
        recorded_at: new Date(2026, 11, 15, 10).toISOString(), status: 'completed', finalized: true,
        view: null, side: null },
      { id: 'today', patientId: 'patient-2', patientName: 'Patient Two', kind: 'standing',
        recorded_at: new Date(2026, 11, 16, 9).toISOString(), status: 'recorded', finalized: false,
        view: 'front', side: null },
    ],
  }
  expect(summarizeClinicalWorkspace(data, reference)).toMatchObject({
    totalPatients: 2, totalAssessments: 2, todaysAssessments: 1,
    recentAssessments: [{ id: 'today' }, { id: 'older' }],
  })
})

it('does not replace an unavailable API response with sample records', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
  await expect(loadClinicalWorkspace(new AbortController().signal)).rejects.toMatchObject({ status: 401 })
})
