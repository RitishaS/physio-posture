import { afterEach, expect, it, vi } from 'vitest'
import { clinicalApi } from './clinicalApi'

afterEach(() => vi.unstubAllGlobals())

it('loads the signed-in clinician profile from the existing session endpoint', async () => {
  const session = {
    csrf_token: 'csrf', expires_at: '2026-12-16T10:00:00Z', email: 'doctor@example.test',
    display_name: 'Avery Taylor',
  }
  const fetch = vi.fn().mockResolvedValue(Response.json(session))
  vi.stubGlobal('fetch', fetch)
  await expect(clinicalApi.session(new AbortController().signal)).resolves.toEqual(session)
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/clinician/session', expect.objectContaining({
    credentials: 'same-origin', cache: 'no-store',
  }))
})

it('saves the signed-in clinician display name using the session CSRF token', async () => {
  const session = {
    csrf_token: 'csrf', expires_at: '2026-12-16T10:00:00Z', email: 'doctor@example.test',
    display_name: 'Avery Taylor',
  }
  const fetch = vi.fn().mockResolvedValue(Response.json(session))
  vi.stubGlobal('fetch', fetch)
  await expect(clinicalApi.saveClinicianProfile('Avery Taylor', 'csrf')).resolves.toEqual(session)
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/clinician/profile', expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ display_name: 'Avery Taylor' }), credentials: 'same-origin',
  }))
  expect(fetch.mock.calls[0][1].headers.get('X-CSRF-Token')).toBe('csrf')
})

it('opens a measurement-only assessment capture with the existing clinician session', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ id: 'capture-1', patient_id: 'patient-1', image_permitted: false }))
  vi.stubGlobal('fetch', fetch)
  await clinicalApi.openAssessmentCapture('capture-1', 'patient-1', 'session-token')
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/clinician/standing/captures/capture-1', expect.objectContaining({
    method: 'PUT', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store',
    body: JSON.stringify({ patient_id: 'patient-1', purpose: 'full-assessment' }),
  }))
  expect(fetch.mock.calls[0][1].headers.get('X-CSRF-Token')).toBe('session-token')
})

it('surfaces an expired clinical session without falling back to demo patient data', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
  await expect(clinicalApi.patients(new AbortController().signal)).rejects.toMatchObject({ status: 401 })
})

it('loads and saves the static list for the requested patient with session credentials', async () => {
  const config = { revision: 0, steps: [{
    assessment_id: 'cobra', sequence: 1, duration_seconds: 12, flexibility_type: 'back-strength',
  }] }
  const saved = { ...config, revision: 1 }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ revision: 0, steps: [] }))
    .mockResolvedValueOnce(Response.json(saved))
  vi.stubGlobal('fetch', fetch)
  const signal = new AbortController().signal
  const path = '/api/clinician/patients/patient-1/self-assessment/static-posture'
  await clinicalApi.selfAssessment('patient-1', 'static-posture', signal)
  await expect(clinicalApi.saveSelfAssessment('patient-1', 'static-posture', config, 'csrf')).resolves.toEqual(saved)
  expect(fetch).toHaveBeenNthCalledWith(1, path, expect.objectContaining({ method: 'GET', signal }))
  expect(fetch).toHaveBeenNthCalledWith(2, path, expect.objectContaining({
    method: 'PUT', credentials: 'same-origin', body: JSON.stringify(config),
  }))
  expect(fetch.mock.calls[1][1].headers.get('X-CSRF-Token')).toBe('csrf')
})

it('starts, loads, and saves an execution using the clinical session APIs', async () => {
  const execution = {
    id: 'execution-1', patient_id: 'patient-1', category: 'static-posture', config_revision: 3,
    steps: [], results: [], status: 'in_progress', revision: 0, created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z', finalized: false, reviewed_by: null,
  }
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json(execution, { status: 201 }))
    .mockResolvedValueOnce(Response.json(execution))
    .mockResolvedValueOnce(Response.json({ ...execution, revision: 1, status: 'completed', finalized: true }))
  vi.stubGlobal('fetch', fetch)
  await expect(clinicalApi.startAssessmentExecution('execution-1', 'patient-1', 'capture-1',
    'static-posture', 'csrf')).resolves.toEqual(execution)
  await expect(clinicalApi.assessmentExecution('execution-1')).resolves.toEqual(execution)
  await expect(clinicalApi.saveAssessmentExecution('execution-1', 0, 'completed', [], 'csrf', true))
    .resolves.toMatchObject({ finalized: true, revision: 1 })
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/clinician/assessment-executions',
    '/api/clinician/assessment-executions/execution-1',
    '/api/clinician/assessment-executions/execution-1',
  ])
  expect(fetch.mock.calls[0][1].body).toContain('"capture_id":"capture-1"')
  expect(fetch.mock.calls[0][1].headers.get('X-CSRF-Token')).toBe('csrf')
  expect(fetch.mock.calls[2][1].body).toContain('"finalized":true')
})
