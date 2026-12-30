/// <reference types="node" />
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'vite'
import { describe, expect, it } from 'vitest'
import type { PatientRecord, PatientSearch } from '../features/auth/clinicalApi'

const browser = [process.env.CHROME_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome']
  .find(path => path && existsSync(path))
const poseAssets = new Map([
  ['mediapipe/pose_landmarker_full.task', 'application/octet-stream'],
  ['mediapipe/pose_landmarker_lite.task', 'application/octet-stream'],
  ['mediapipe/wasm/vision_wasm_internal.js', 'text/javascript'],
  ['mediapipe/wasm/vision_wasm_internal.wasm', 'application/wasm'],
  ['mediapipe/wasm/vision_wasm_module_internal.js', 'text/javascript'],
  ['mediapipe/wasm/vision_wasm_module_internal.wasm', 'application/wasm'],
])
const posePublic = new URL('../../../shared/public/', import.meta.url)
const modelAsset = (variant: 'full' | 'lite') => `mediapipe/pose_landmarker_${variant}.task`
const hasFullModel = existsSync(new URL(modelAsset('full'), posePublic))
const hasLiteModel = existsSync(new URL(modelAsset('lite'), posePublic))
const normalPoseDiagnostics = /^(Graph (successfully started running|finished closing successfully)\.|I\d{4} .* gl_context\.cc:\d+\] GL version: .+|W\d{4} .* gl_context\.cc:\d+\] OpenGL error checking is disabled|I\d{4} .* gl_context_webgl\.cc:\d+\] Successfully destroyed WebGL context with handle \d+|INFO: Created TensorFlow Lite XNNPACK delegate for CPU\.)$/

// Serve an in-memory production build on a fresh origin so browser storage starts empty.
async function serveClinicalFixture({ authenticated = true, standingOnly = false, replay = false, empty = false } = {}) {
  const clinicalPatientId = 'c915e72d-4c79-4d86-b345-f9dfdd4f5c2a'
  const snapshotRequests: string[] = []
  const cobraRequests: string[] = []
  const output = await build({
    define: {
      'import.meta.env.VITE_STANDING_SYNTHETIC_PATIENT_ID': JSON.stringify(clinicalPatientId),
      // Keep this loopback fixture independent of the workstation's HTTPS sign-in link.
      'import.meta.env.VITE_PHYSIO_CLINIC_HTTPS_ORIGIN': JSON.stringify(''),
    },
    logLevel: 'silent', build: { write: false },
    plugins: [{
      name: 'assessment-pose-test-fixture',
      enforce: 'pre',
      transform(code, id) {
        if (standingOnly && id.endsWith('/livePosePreview.ts')) {
          // Exercise the real projection without adding an execution preference control.
          return code.replace('configure(initialOptions)', `configure(initialOptions)
            window.testMirror = enabled => {
              video.classList.toggle('camera-mirrored', enabled)
              renderer.setMirrored(enabled)
            }`)
        }
      },
      resolveId(source, importer) {
        if (source === '@mediapipe/tasks-vision' && importer?.endsWith('/shared/pose/poseLandmarker.ts')) {
          return '\0assessment-pose-test-fixture'
        }
      },
      load(id) {
        if (id.endsWith('/backend/app/schemas/static_posture_catalog.json')) {
          const catalog = JSON.parse(readFileSync(id, 'utf8'))
          const pose = catalog.groups[0].assessments.find((entry: { id: string }) => entry.id === 'posture-left')
          pose.instructions = 'Configured guidance for the left view.'
          pose.approvedReference = { image: '/fixture-media/reference.gif', video: '/fixture-media/unreadable.webm' }
          return JSON.stringify(catalog)
        }
        if (id !== '\0assessment-pose-test-fixture') return
        return `
          import { FilesetResolver, PoseLandmarker as MediaPipe } from '@mediapipe/tasks-vision';
          export { FilesetResolver };
          export const PoseLandmarker = {
            async createFromOptions(...options) {
              window.modelStarts = (window.modelStarts || 0) + 1
              const model = await MediaPipe.createFromOptions(...options);
              return {
                detectForVideo(...frame) {
                  if ('standingFixture' in window) {
                    if (window.varyShoulder) {
                      window.standingFixture[12].y = .25 + (window.varyShoulder++ % 5) * .01
                    }
                    if (window.countHoldFrames && window.standingFixture?.length) {
                      window.holdFrames++
                      if (window.holdFrames === 4 && window.stopAtFour) window.freezeStandingVideo = true
                    }
                    return window.standingFixture
                      ? { landmarks: [window.standingFixture], worldLandmarks: [] }
                      : { landmarks: [], worldLandmarks: [] };
                  }
                  return model.detectForVideo(...frame);
                },
                close() { model.close(); },
              };
            },
          };
        `
      },
    }],
  })
  if (!('output' in output)) throw new Error('Expected a single build')
  if (!output.output.some(item => item.type === 'chunk' && item.code.includes('window.standingFixture'))) {
    throw new Error('The browser build is missing the Standing landmark fixture')
  }
  let signedIn = authenticated
  const clinicianPassword = randomUUID()
  const clinicianSession = {
    csrf_token: 'fixture-csrf', expires_at: '2027-01-01T00:00:00Z', email: 'doctor@example.test',
    display_name: 'Avery Taylor',
  }
  const patients = new Map<string, PatientRecord>(empty ? [] : [[clinicalPatientId, {
    id: clinicalPatientId, full_name: 'Synthetic Patient', date_of_birth: '2000-01-01',
  }]])
  const executionSteps = standingOnly ? ['anterior', 'posterior', 'left', 'right'].map((view, i) => ({
    assessment_id: 'posture-' + view, sequence: i + 1, duration_seconds: replay ? 2 : i === 0 ? 15 : 3, flexibility_type: null,
  })) : [
    { assessment_id: 'cobra', sequence: 1, duration_seconds: 2, flexibility_type: 'back-strength' },
    { assessment_id: 'posture-left', sequence: 2, duration_seconds: 1, flexibility_type: null },
    { assessment_id: 'sitting-cervical-flexion', sequence: 3, duration_seconds: 1, flexibility_type: 'cervical-flexibility' },
    { assessment_id: 'chair', sequence: 4, duration_seconds: 1, flexibility_type: null },
  ]
  const captures = new Map<string, { id: string; patient_id: string; image_permitted: boolean }>()
  let revokeCapture = false
  const executions = new Map<string, Record<string, unknown>>()
  let reportPdf: Buffer | undefined
  let replayPreview: unknown
  const requests: unknown[] = []
  function json(response: import('node:http').ServerResponse, value: unknown, status = 200) {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    response.end(JSON.stringify(value))
  }
  async function body(request: import('node:http').IncomingMessage) {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    return JSON.parse(Buffer.concat(chunks).toString())
  }
  const modelRequests: string[] = []
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (url.pathname.startsWith('/api/clinician/')) {
      const path = url.pathname
      const comparisonPath = path.match(/^\/api\/clinician\/patients\/([^/]+)\/assessment-comparison(\/pdf)?$/)
      if (comparisonPath) {
        if (!signedIn) return json(response, { detail: 'Sign in required' }, 401)
        const patient = patients.get(comparisonPath[1])
        const records = ['first_id', 'second_id'].map(key => executions.get(url.searchParams.get(key) ?? ''))
        const [first, second] = records
        if (!patient || !first || !second || records.some(record => record?.patient_id !== patient.id)) {
          return json(response, { detail: 'Not found' }, 404)
        }
        const [before, after] = [first, second].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        if (comparisonPath[2] && reportPdf) {
          response.writeHead(200, { 'Content-Type': 'application/pdf' })
          return response.end(reportPdf)
        }
        const meta = (record: Record<string, unknown>) => ({
          id: record.id, kind: 'full', title: 'Full assessment', revision: record.revision, recorded_at: record.created_at,
        })
        const trunk = (record: Record<string, unknown>) =>
          (record.results as { assessment_id: string; preview_angles: { trunk?: number } }[])
            .find(result => result.assessment_id === 'posture-left')?.preview_angles.trunk
        const previousTrunk = trunk(before)
        const currentTrunk = trunk(after)
        if (previousTrunk === undefined || currentTrunk === undefined) {
          return json(response, { detail: 'Missing fixture measurement' }, 500)
        }
        return json(response, {
          patient_id: patient.id, patient_name: patient.full_name, previous: meta(before), current: meta(after),
          rows: [
            { parameter: 'Trunk inclination', previous: previousTrunk.toFixed(1) + '°',
              current: currentTrunk.toFixed(1) + '°', difference: (currentTrunk - previousTrunk).toFixed(1) + '°',
              comparable: true },
            { parameter: 'Right view', previous: 'Not performed in previous assessment', current: '4°',
              difference: 'Unavailable', comparable: false },
          ],
        })
      }
      const reportPath = path.match(/^\/api\/clinician\/assessment-reports\/([^/]+)(\/pdf)?$/)
      if (reportPath) {
        if (!signedIn) return json(response, { detail: 'Sign in required' }, 401)
        const record = executions.get(reportPath[1])
        const patient = record && patients.get(String(record.patient_id))
        if (!record || !patient) return json(response, { detail: 'Not found' }, 404)
        if (reportPath[2] && reportPdf) {
          response.writeHead(200, { 'Content-Type': 'application/pdf' })
          return response.end(reportPdf)
        }
        if (replayPreview) return json(response, replayPreview)
        const field = (label: string, value: string) => ({ label, value })
        return json(response, { assessment_id: record.id, kind: 'full', revision: record.revision, sections: [
          { title: 'Patient information', fields: [field('Patient name', patient.full_name), field('Patient ID', patient.id)], groups: [] },
          { title: 'Assessment results', fields: [], message: 'Unavailable - no posture images were saved.', groups: [] },
          { title: 'Clinical review', fields: [field('Review status', record.finalized ? 'Finalized' : 'Pending review')], groups: [] },
        ] })
      }
      if (path === '/api/clinician/login' && request.method === 'POST') {
        const credentials = await body(request)
        if (credentials.email !== clinicianSession.email || credentials.password !== clinicianPassword) {
          return json(response, { detail: 'Email or password is incorrect.' }, 401)
        }
        signedIn = true
        return json(response, clinicianSession)
      }
      if (path === '/api/clinician/session' && request.method === 'GET') {
        if (!signedIn) return json(response, { detail: 'Sign in required' }, 401)
        return json(response, clinicianSession)
      }
      if (request.method !== 'GET' && request.headers['x-csrf-token'] !== 'fixture-csrf') {
        return json(response, { detail: 'CSRF token required' }, 403)
      }
      if (path === '/api/clinician/logout' && request.method === 'POST') {
        signedIn = false
        response.writeHead(204).end()
        return
      }
      if (path === '/api/clinician/patients' && request.method === 'GET') {
        return json(response, [...patients.values()].map(({ id, full_name, date_of_birth, gender }) =>
          ({ id, full_name, date_of_birth, gender })))
      }
      if (path === '/api/clinician/patients/search' && request.method === 'POST') {
        const { query, gender, assessments, offset = 0, limit = 50 } = await body(request) as PatientSearch
        const term = query.trim().toLowerCase()
        const rows = [...patients.values()].filter(patient => {
          const hasAssessment = [...executions.values()].some(record => record.patient_id === patient.id && record.status !== 'in_progress')
          return (patient.id.includes(term) || patient.full_name.toLowerCase().includes(term)) &&
            (!gender || (patient.gender ?? 'not_recorded') === gender) &&
            (!assessments || hasAssessment === (assessments === 'with'))
        }).sort((a, b) => a.full_name.localeCompare(b.full_name))
        return json(response, rows.slice(offset, offset + limit).map(({ id, full_name, date_of_birth, gender }) =>
          ({ id, full_name, date_of_birth, gender })))
      }
      if (path === '/api/clinician/patients' && request.method === 'POST') {
        const patient = { ...await body(request), id: randomUUID() }
        patients.set(patient.id, patient)
        return json(response, patient, 201)
      }
      const patientMatch = path.match(/^\/api\/clinician\/patients\/([^/]+)$/)
      if (patientMatch) {
        const patient = patients.get(patientMatch[1])
        if (!patient) return json(response, { detail: 'Patient not found' }, 404)
        if (request.method === 'PUT') {
          const updated = { ...patient, ...await body(request), id: patient.id }
          patients.set(patient.id, updated)
          return json(response, updated)
        }
        if (request.method === 'GET') {
          const assessments = [...executions.values()].filter(record => record.patient_id === patient.id &&
            (record.status !== 'in_progress' || url.searchParams.get('include_incomplete') === 'true'))
            .reverse().map(record => ({ id: record.id, kind: 'full', recorded_at: record.created_at,
              status: record.status, finalized: record.finalized, view: null, side: null }))
          return json(response, { ...patient, assessments: url.searchParams.has('include_assessments') ? assessments : [] })
        }
      }
      if (path === `/api/clinician/patients/${clinicalPatientId}/self-assessment/static-posture` &&
        request.method === 'GET') {
        return json(response, { revision: 3, steps: executionSteps })
      }
      if (path.startsWith('/api/clinician/standing/captures/')) {
        const captureId = path.split('/').pop()!
        if (request.method === 'PUT') {
          const payload = await body(request)
          if (payload.purpose !== 'full-assessment' || payload.patient_id !== clinicalPatientId) return json(response, {}, 403)
          const value = { id: captureId, patient_id: clinicalPatientId, image_permitted: false }
          captures.set(captureId, value)
          return json(response, value)
        }
        if (request.method === 'GET' && revokeCapture) return json(response, {}, 403)
        if (request.method === 'GET' && captures.has(captureId)) return json(response, captures.get(captureId))
        if (request.method === 'DELETE') {
          captures.delete(captureId)
          response.writeHead(204).end()
          return
        }
      }
      if (path === '/api/clinician/assessment-executions' && request.method === 'POST') {
        const payload = await body(request)
        const now = new Date().toISOString()
        const execution = {
          id: payload.execution_id,
          patient_id: clinicalPatientId,
          category: 'static-posture',
          config_revision: 3,
          steps: executionSteps,
          results: executionSteps.map(step => ({
            ...step, status: 'pending', elapsed_seconds: 0, detected_samples: 0, missing_samples: 0,
            landmark_count: 0, quality_status: 'unverified', result_valid: false,
            unavailable_reason: 'not-assessed', attempts: 0, observation: '', preview_angles: {},
          })),
          status: 'in_progress',
          revision: 0,
          created_at: now,
          updated_at: now,
          finalized: false,
          reviewed_by: null,
        }
        executions.set(execution.id, execution)
        return json(response, execution, 201)
      }
      if (path === '/api/clinician/assessment-executions/previous' && request.method === 'GET') {
        const latest = [...executions.values()].reverse().find(execution => execution.finalized)
        const result = (latest?.results as { assessment_id: string; status: string }[] | undefined)?.find(step =>
          step.assessment_id === url.searchParams.get('assessment_id') && step.status === 'completed')
        return json(response, result ? { recorded_at: latest?.updated_at, result } : null)
      }
      const executionId = path.split('/').pop()!
      const execution = executions.get(executionId)
      if (execution && request.method === 'GET') return json(response, execution)
      if (execution && request.method === 'PUT') {
        const payload = await body(request)
        if (replay) requests.push(payload)
        if (payload.results[0]?.cobra_measurements && payload.results[0].attempts === 1) {
          cobraRequests.push(JSON.stringify(payload))
          if (cobraRequests.length === 1) return json(response, { detail: 'Synthetic Cobra interruption' }, 503)
        }
        if (!standingOnly && JSON.stringify(payload).includes('"standing_measurements"')) {
          snapshotRequests.push(JSON.stringify(payload))
          if (snapshotRequests.length === 1) return json(response, { detail: 'Synthetic interruption' }, 503)
        }
        Object.assign(execution, {
          status: payload.status,
          results: payload.results,
          revision: Number(execution.revision) + 1,
          finalized: payload.finalized === true,
          reviewed_by: payload.finalized ? 'fixture-clinician' : null,
          updated_at: new Date().toISOString(),
        })
        return json(response, execution)
      }
      return json(response, { detail: 'Not found' }, 404)
    }
    const path = request.url?.slice(1) ?? ''
    response.setHeader('Content-Security-Policy', "connect-src 'self'")
    if (path === 'fixture-media/reference.gif') {
      response.writeHead(200, { 'Content-Type': 'image/gif' })
      return response.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'))
    }
    if (path === 'fixture-media/unreadable.webm') {
      await delay(300)
      response.writeHead(200, { 'Content-Type': 'video/webm' })
      return response.end('Intentionally unreadable reference fixture')
    }
    const type = poseAssets.get(path)
    if (type) {
      if (path.endsWith('.task')) modelRequests.push(path)
      const file = output.output.find(item => item.fileName === path)
      const model = new URL(path, posePublic)
      const contents = file?.type === 'asset' ? file.source :
        path.endsWith('.task') && existsSync(model) ? readFileSync(model) : undefined
      if (contents === undefined) return response.writeHead(404).end()
      response.setHeader('Content-Type', type)
      return response.end(contents)
    }
    const file = output.output.find(item => item.fileName === (path.startsWith('assets/') ? path : 'index.html'))
    if (!file) return response.writeHead(404).end()
    response.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' :
      path.endsWith('.css') ? 'text/css' : path.endsWith('.woff2') ? 'font/woff2' :
        path.endsWith('.mp4') ? 'video/mp4' : 'text/html')
    response.end(file.type === 'chunk' ? file.code : file.source)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No test origin')
  return {
    origin: 'http://127.0.0.1:' + address.port, server, modelRequests, clinicianPassword,
    setReportPdf: (pdf: Buffer) => { reportPdf = pdf },
    revoke: () => { revokeCapture = true },
    replaySaved() {
      const current = [...executions.values()][0]
      const result = spawnSync(process.platform === 'win32' ? '../.venv/Scripts/python.exe' : '../.venv/bin/python',
        ['-m', 'pytest', '-qs', 'tests/test_assessment_execution.py::test_browser_standing_replay'], {
          cwd: '../backend', windowsHide: true, encoding: 'utf8', timeout: 45000,
          env: { ...process.env, PHYSIO_REPLAY_STDIN: '1' },
          input: JSON.stringify({ id: current.id, steps: executionSteps, requests }),
        })
      expect(result.status, result.stderr || result.stdout).toBe(0)
      const data = JSON.parse(result.stdout.split('REPLAY=')[1].split('\n')[0])
      executions.clear()
      for (const record of data.records) executions.set(record.id, { ...record, patient_id: clinicalPatientId })
      replayPreview = data.preview
      expect(data.pages).toBeGreaterThan(1)
      const sizes = requests.map(request => Buffer.byteLength(JSON.stringify(request)))
      expect(Math.max(...sizes)).toBeLessThan(4 * 8192)
      console.info('Synthetic four-view replay', { requests: requests.length, maxBytes: Math.max(...sizes), pages: data.pages })
    },
    addCompletedExecution: (sourceId: string, trunk: number) => {
      const source = executions.get(sourceId)
      if (!source) throw new Error('Missing completed assessment fixture')
      const record = structuredClone(source)
      const id = randomUUID()
      const pose = (record.results as { assessment_id: string; preview_angles: { trunk?: number } }[])
        .find(result => result.assessment_id === 'posture-left')
      if (!pose) throw new Error('Missing saved posture result')
      pose.preview_angles.trunk = trunk
      executions.set(id, { ...record, id, created_at: new Date(Date.now() + 1000 * executions.size).toISOString() })
      return id
    },
    snapshotRequests, cobraRequests, captureCount: () => captures.size, executions: () => [...executions.values()],
  }
}

// Only connect to the new headless test profile, never an existing user browser.
async function connect(profile: string, origin: string, failures: string[], cameraTest: {
  enabled: boolean
  revoked?: boolean
  directory?: boolean
}) {
  const portFile = join(profile, 'DevToolsActivePort')
  let port = 0
  for (let i = 0; i < 200 && !port; i++) {
    try {
      port = Number(readFileSync(portFile, 'utf8').split('\n')[0])
    } catch (error) {
      if (!['ENOENT', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    }
    if (!port) await delay(50)
  }
  if (!port) throw new Error('Chrome did not publish its DevTools port')
  const response = await fetch('http://127.0.0.1:' + port + '/json/list')
  const pages: { type: string; webSocketDebuggerUrl: string }[] = await response.json()
  const socket = new WebSocket(pages.find(page => page.type === 'page')!.webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = reject
  })
  let id = 0
  const pending = new Map<number, (message: string) => void>()
  socket.onmessage = event => {
    const { id, method, params } = JSON.parse(event.data)
    if (id) {
      pending.get(id)?.(event.data)
      pending.delete(id)
    }
    if (method === 'Runtime.exceptionThrown') failures.push(method)
    if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'log'].includes(params.type)) {
      const message = params.args.map((arg: { value?: string; description?: string }) =>
        arg.value ?? arg.description ?? '').join(' ').trim()
      if (!cameraTest.enabled || params.type === 'error' || !normalPoseDiagnostics.test(message)) {
        failures.push(`${params.type}: ${message}`)
      }
    }
    if (method === 'Network.requestWillBeSent') {
      const { url, method } = params.request
      if (!url.startsWith('data:')) {
        const target = new URL(url)
        const expectedPose = cameraTest.enabled && poseAssets.has(target.pathname.slice(1))
        const expectedClinicalApi = (cameraTest.enabled && target.pathname.startsWith('/api/clinician/')) ||
          (cameraTest.directory && method === 'POST' &&
            ['/api/clinician/login', '/api/clinician/patients/search'].includes(target.pathname)) ||
          (method === 'GET' && (target.pathname === '/api/clinician/session' ||
            target.pathname.startsWith('/api/clinician/assessment-reports/')))
        if (target.origin !== origin || /\/consent(?:\/|$)/.test(target.pathname) ||
          (!expectedClinicalApi && method !== 'GET') ||
          (['Fetch', 'XHR', 'Ping'].includes(params.type) &&
            !expectedPose && !expectedClinicalApi)) {
          failures.push('Unexpected request: ' + target.origin + target.pathname)
        }
      }
    }
    if (method === 'Network.responseReceived' && params.response.status >= 400 &&
      !(cameraTest.enabled && params.response.status === 503 &&
        params.response.url.startsWith(origin + '/api/clinician/assessment-executions/')) &&
      !(cameraTest.revoked && params.response.status === 403 &&
        params.response.url.startsWith(origin + '/api/clinician/standing/captures/')) &&
      !(params.response.status === 401 && (params.response.url === origin + '/api/clinician/session' ||
        params.response.url.startsWith(origin + '/api/clinician/assessment-reports/'))) &&
      !(cameraTest.enabled && params.response.status === 404 && (
        (!hasFullModel && params.response.url === `${origin}/${modelAsset('full')}`) ||
        (!hasLiteModel && params.response.url === `${origin}/${modelAsset('lite')}`)
      ))) failures.push('HTTP error')
    if (method?.startsWith('DOMStorage.domStorageItem')) failures.push('Browser storage write')
  }
  async function send(method: string, params: object = {}) {
    const raw = await new Promise<string>(resolve => {
      pending.set(++id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
    const message = JSON.parse(raw)
    if (message.error) throw new Error(message.error.message)
    return message.result
  }
  return { socket, send }
}


function clinicalControls(send: Awaited<ReturnType<typeof connect>>['send']) {
  async function evaluate(expression: string) {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true })
    if (reply.exceptionDetails) throw new Error('Browser assertion failed: ' + expression)
    return reply.result.value
  }
  async function waitFor(expression: string, attempts = 400) {
    for (let i = 0; i < attempts; i++) {
      if (await evaluate(expression)) return
      await delay(25)
    }
    throw new Error('Timed out waiting for ' + expression)
  }
  const visible = (selector: string) => waitFor(
    'document.querySelector(' + JSON.stringify(selector) + ')?.getClientRects().length',
  )
  const clickText = (value: string) => evaluate(`(() => {
    const button = Array.from(document.querySelectorAll('button, a'))
      .find(item => item.textContent?.trim() === ${JSON.stringify(value)});
    if (!button || button.getAttribute('disabled') !== null) throw new Error('Unavailable button: ' + ${JSON.stringify(value)});
    button.click();
    return true;
  })()`)
  const text = (value: string) => waitFor('document.body?.innerText.includes(' + JSON.stringify(value) + ')')
  async function fill(selector: string, value: string) {
    await evaluate(`(input => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })(document.querySelector(${JSON.stringify(selector)}))`)
  }
  const installCamera = () => evaluate(`(() => {
    window.testTracks = [];
    // Observe the actual application's canvas commands without saving pixels.
    const ctx = document.querySelector('.camera-surface canvas').getContext('2d');
    const clear = ctx.clearRect.bind(ctx);
    const label = ctx.fillText.bind(ctx);
    const box = ctx.fillRect.bind(ctx);
    ctx.fillRect = (x,y,w,h) => {
      window.labelBoxes.push({x,y,w,h});
      box(x,y,w,h);
    };
    const arc = ctx.arc.bind(ctx);
    const line = ctx.lineTo.bind(ctx);
    ctx.clearRect = (...args) => {
      window.angleLabels = [];
      window.labelBoxes = [];
      window.sweeps = [];
      window.landmarkMarkers = [];
      window.skeletonLines = 0;
      clear(...args);
    };
    ctx.fillText = (text, ...args) => {
      window.angleLabels.push(text);
      label(text, ...args);
    };
    ctx.arc = (...args) => {
      if (args.length === 6) window.sweeps.push(args[4] - args[3]);
      else window.landmarkMarkers.push(args.slice(0, 2));
      arc(...args);
    };
    ctx.lineTo = (...args) => {
      window.skeletonLines++;
      line(...args);
    };
    navigator.mediaDevices.getUserMedia = async () => {
      const source = document.createElement('canvas');
      window.syntheticSource = source; source.width = 320; source.height = 240;
      const context = source.getContext('2d');
      context.fillRect(0, 0, 320, 240);
      const stream = source.captureStream(12);
      const track = stream.getVideoTracks()[0];
      window.testTracks.push(track);
      const timer = setInterval(() => {
        if (track.readyState !== 'live') { clearInterval(timer); return; }
        if (window.freezeStandingVideo) return;
        context.fillRect(0, 0, 320, 240);
      }, 90);
      return stream;
    };
  })()`)
  return { evaluate, waitFor, visible, clickText, text, fill, installCamera }
}

describe('clinical browser workflows', { concurrent: false }, () => {
it.skipIf(!browser || !hasFullModel)('isolates all four live Standing views through camera and assessment transitions', async () => {
  const { server, origin, modelRequests, revoke } = await serveClinicalFixture({ standingOnly: true })
  const profile = mkdtempSync(join(tmpdir(), 'physio-standing-'))
  const child = spawn(browser!, ['--headless', '--no-first-run', '--disable-extensions', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const failures: string[] = []
  const cameraTest = { enabled: true, revoked: false }
  let connection: Awaited<ReturnType<typeof connect>> | undefined
  try {
    connection = await connect(profile, origin, failures, cameraTest)
    const { send } = connection
    for (const domain of ['Page', 'Runtime', 'Network', 'DOMStorage']) await send(domain + '.enable')
    const { evaluate, waitFor, visible, clickText, text, fill, installCamera } = clinicalControls(send)
    await send('Page.navigate', { url: origin + '/patients/c915e72d-4c79-4d86-b345-f9dfdd4f5c2a/assessment' })
    await visible('#current-assessment-heading')
    await installCamera()
    await evaluate(`(() => {
      const point = (x,y) => ({ x, y, z: 0, visibility: 1 })
      const data = window.standingFixture = Array.from({length: 33}, () => point(.5,.5))
      for (const side of [0, 1]) {
        const x = side ? .7 : .3
        data[7+side] = point(x,.1)
        data[11+side] = point(x,.25)
        data[23+side] = point(x,.5)
        data[25+side] = point(x,.7)
        data[27+side] = point(x,.9)
        data[31+side] = point(x+.1,.9)
      }
    })()`)
    const panel = 'document.querySelector(".standing-live-values")'
    const empty = '!' + panel + '?.innerText.includes("°")'
    const ready = (count: number) => waitFor(panel + '?.querySelectorAll("li").length === ' + count +
      ' && !' + panel + '.innerText.includes("Unavailable")')
    await clickText('Start Camera')
    await ready(8)
    await evaluate('document.querySelector(".standing-diagnostics summary").click()')
    await visible('.standing-diagnostics table')
    await evaluate('window.standingFixture[23].visibility = .69; window.standingFixture[28].y = 1.01')
    await waitFor(`(() => {
      const checks = Array.from(document.querySelectorAll('.standing-diagnostics li'), row => row.textContent);
      return checks[0]?.includes('Shoulder-line inclination') && checks[0].includes('Rolling median — Available') &&
        checks[1]?.includes('Hip-line inclination') && checks[1].includes('visibility below threshold') &&
        checks[2]?.includes('Knee deviation · left') && checks[2].includes('visibility below threshold') &&
        checks[3]?.includes('Knee deviation · right') && checks[3].includes('image landmark out of frame');
    })()`)
    expect(await evaluate('document.querySelector(".standing-diagnostics table").textContent')).toContain('0.69')
    expect(await evaluate('document.querySelector(".standing-diagnostics table").textContent')).toContain('1.01')
    await evaluate('window.standingFixture[23].visibility = .70; window.standingFixture[28].y = .9')
    await ready(8)
    await evaluate('document.querySelector(".standing-diagnostics summary").click()')
    await waitFor('!document.querySelector(".standing-diagnostics table")')
    const checked = 'document.querySelectorAll(".standing-controls input:checked").length'
    const toggle = (index: number) => evaluate('document.querySelectorAll(".standing-controls input")[' + index + '].click()')
    const labels = (count: number) => waitFor('window.angleLabels.length === ' + count)
    async function checkCaption(count: number) {
      for (const width of [320, 360, 390, 768, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
        for (const mirror of [true, false]) {
          await evaluate(`window.testMirror(${mirror}); window.layoutReady = false;
            requestAnimationFrame(() => requestAnimationFrame(() => { window.layoutReady = true }))`)
          await waitFor('window.layoutReady && window.angleLabels.length > 0')
          const layout = await evaluate(`(() => {
            const canvas = document.querySelector('.camera-surface canvas').getBoundingClientRect()
            const caption = document.querySelector('.standing-camera-caption').getBoundingClientRect()
            const video = document.querySelector('.camera-surface video')
            const scale = Math.min(canvas.width/video.videoWidth, canvas.height/video.videoHeight)
            const left = (canvas.width - video.videoWidth*scale)/2
            const top = (canvas.height - video.videoHeight*scale)/2
            const boxes = window.labelBoxes
            return {
              separate: caption.bottom <= canvas.top && caption.left >= 0 && caption.right <= innerWidth,
              labels: boxes.length === window.angleLabels.length && boxes.length <= ${count},
              inside: boxes.every(b => b.x >= left-.01 && b.y >= top-.01 &&
                b.x+b.w <= canvas.width-left+.01 && b.y+b.h <= canvas.height-top+.01),
              distinct: boxes.every((b,i) => boxes.slice(i+1).every(c =>
                b.x+b.w <= c.x+.01 || c.x+c.w <= b.x+.01 || b.y+b.h <= c.y+.01 || c.y+c.h <= b.y+.01))
            }
          })()`)
          expect(layout, `width ${width}, mirrored ${mirror}`).toEqual({
            separate: true, labels: true, inside: true, distinct: true,
          })
        }
      }
      await send('Emulation.clearDeviceMetricsOverride')
      await labels(count)
    }
    await text('Camera labels show the current frame')
    expect(await evaluate(checked)).toBe(0)
    expect(await evaluate('window.angleLabels')).toEqual([])
    expect(await evaluate('window.sweeps')).toEqual([])
    expect(await evaluate('Array.from(document.querySelectorAll(".standing-controls input")).every(n => n.labels[0].innerText.trim())')).toBe(true)
    const starts = await evaluate('window.modelStarts')
    await toggle(0)
    await labels(1)
    await text('Front view · Current frame')
    expect(await evaluate('window.angleLabels')).toEqual(['Shoulders 0.0°'])
    // A single new frame changes the arc and label while the median stays level.
    await evaluate('window.standingFixture[11].y = .35; window.countHoldFrames = true; window.holdFrames = 3; window.stopAtFour = true')
    await waitFor('window.freezeStandingVideo && window.sweeps.length === 1')
    expect(await evaluate('window.angleLabels')).toEqual(['Shoulders -10.6°'])
    expect(await evaluate('window.sweeps[0]')).toBeCloseTo(-Math.atan2(24, 128), 5)
    expect(await evaluate(panel + '.querySelector("strong").textContent')).toBe('0.0°')
    await evaluate('window.standingFixture[11].y = .25; window.freezeStandingVideo = window.stopAtFour = window.countHoldFrames = false')
    await toggle(1)
    await labels(2)
    await toggle(0)
    await waitFor('window.angleLabels.length === 1 && window.angleLabels[0] === "Hips 0.0°"')
    await clickText('Select All')
    await labels(8)
    expect(await evaluate(checked)).toBe(8)
    await checkCaption(8)
    await clickText('Clear All')
    await labels(0)
    await ready(8)
    expect(await evaluate('window.modelStarts')).toBe(starts)
    await toggle(0)
    await labels(1)
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: false })
    expect(await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)
    await send('Emulation.clearDeviceMetricsOverride')
    if (hasLiteModel) {
      await fill('select[name="poseModel"]', 'lite')
      await waitFor(empty)
      await labels(0)
      await ready(8)
      await labels(1)
    }
    await evaluate('window.syntheticSource.width = 480')
    await waitFor('document.querySelector(".camera-surface video").videoWidth === 480')
    await waitFor(empty)
    await ready(8)
    await evaluate(`Object.defineProperty(document, 'hidden', {configurable:true, value:true});
      document.dispatchEvent(new Event('visibilitychange'))`)
    await waitFor(empty)
    await labels(0)
    await evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))")
    await ready(8)
    await evaluate(`Object.defineProperty(window.testTracks[0], 'muted', {configurable:true, value:true});
      window.testTracks[0].dispatchEvent(new Event('mute'))`)
    await waitFor(empty)
    await labels(0)
    await evaluate("delete window.testTracks[0].muted; window.testTracks[0].dispatchEvent(new Event('unmute'))")
    await ready(8)
    const loaded = modelRequests.length
    const initialized = await evaluate('window.modelStarts')
    await labels(1)
    await clickText('Start 3-second countdown')
    await visible('.execution-timer')
    await evaluate('window.holdFrames = 0; window.countHoldFrames = true')
    await waitFor('window.holdFrames >= 5')
    await ready(8)
    await labels(1)
    const numbers = panel + '.querySelectorAll("strong")'
    expect(await evaluate('Array.from(' + numbers + ').filter(n => n.textContent.endsWith("°")).length')).toBe(8)

    // Check the first paint after each action, before another display refresh.
    async function clickAndCheckCleared(action: string) {
      const reply = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `(() => {
        const button = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === "${action}")
        if (!button || button.disabled) return false
        // Count from Resume itself, including any video frame already queued for delivery.
        if ("${action}" === "Resume") {
          window.holdFrames = 0
          window.stopAtFour = true
          window.freezeStandingVideo = false
        }
        button.click()
        return new Promise(resolve => requestAnimationFrame(() => {
          const values = ${numbers}
          resolve(values.length === 8 && Array.from(values).every(n => n.textContent === 'Unavailable'))
        }))
      })()` })
      expect(reply.result.value).toBe(true)
    }
    await clickAndCheckCleared('Pause')
    expect(await evaluate('window.angleLabels')).toEqual([])
    expect(await evaluate(checked)).toBe(1)
    await text('Hold paused')
    await clickAndCheckCleared('Resume')
    await text('Time remaining')
    await waitFor('window.holdFrames === 4')
    await labels(1)
    await delay(550)
    expect(await evaluate('window.holdFrames')).toBe(4)
    expect(await evaluate(empty)).toBe(true)
    await evaluate('window.stopAtFour = false; window.freezeStandingVideo = false')
    await ready(8)
    expect(await evaluate('window.holdFrames')).toBeGreaterThanOrEqual(5)
    await evaluate('window.countHoldFrames = false')
    await clickText('Skip this assessment')
    await text('Assessment skipped')
    await waitFor(empty)
    await clickText('Retake this assessment')
    await ready(8)
    expect(await evaluate(checked)).toBe(0)
    await labels(0)
    await clickText('Select All')
    await labels(8)
    for (const [label, count] of [['Posterior', 8], ['Left', 5], ['Right', 5]] as const) {
      await clickText('Skip this assessment')
      await waitFor(empty)
      await waitFor('document.querySelector("#current-assessment-heading").textContent === "Posture ' + label + ' View"')
      await ready(count)
      expect(await evaluate(checked)).toBe(0)
      await labels(0)
      await clickText('Select All')
      await labels(count)
      expect(await evaluate(checked)).toBe(count)
      await checkCaption(count)
      if (count === 5) expect(await evaluate(panel + '.innerText')).toContain(label.toLowerCase())
    }
    expect(modelRequests.length).toBe(loaded)
    expect(await evaluate('window.modelStarts')).toBe(initialized)
    expect(await evaluate('window.testTracks.length')).toBe(1)
    await clickText('Stop Camera')
    await waitFor('!' + panel)
    await clickText('Start Camera')
    await ready(5)
    expect(await evaluate(checked)).toBe(0)
    await labels(0)
    await evaluate("window.testTracks.at(-1).stop(); window.testTracks.at(-1).dispatchEvent(new Event('ended'))")
    await text('The camera disconnected')
    await waitFor('!' + panel)
    await clickText('Start Camera')
    await ready(5)
    cameraTest.revoked = true
    await clickText('Select All')
    await labels(5)
    revoke()
    await waitFor('document.body.innerText.includes("Camera access ended")', 600)
    await waitFor('!' + panel + ' && window.testTracks.at(-1).readyState === "ended"')
    await labels(0)
    expect(failures).toEqual([])
  } finally {
    server.close()
    if (connection) {
      connection.socket.send(JSON.stringify({ id: 99999, method: 'Browser.close' }))
      connection.socket.close()
    } else child.kill()
    if (child.exitCode == null) await Promise.race([once(child, 'exit'), delay(2500)])
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  }
}, 90000)

it.skipIf(!browser || !hasFullModel)('persists all four timed holds and reloads the saved channels', async () => {
  const { server, origin, executions, replaySaved } = await serveClinicalFixture({ standingOnly: true, replay: true })
  const profile = mkdtempSync(join(tmpdir(), 'physio-standing-'))
  const child = spawn(browser!, ['--headless', '--no-first-run', '--disable-extensions', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const failures: string[] = []
  const cameraTest = { enabled: true, revoked: false }
  let connection: Awaited<ReturnType<typeof connect>> | undefined
  try {
    connection = await connect(profile, origin, failures, cameraTest)
    const { send } = connection
    for (const domain of ['Page', 'Runtime', 'Network', 'DOMStorage']) await send(domain + '.enable')
    const { evaluate, waitFor, visible, clickText, text, installCamera } = clinicalControls(send)
    await send('Page.navigate', { url: origin + '/patients/c915e72d-4c79-4d86-b345-f9dfdd4f5c2a/assessment' })
    await visible('#current-assessment-heading')
    await installCamera()
    await evaluate(`(() => {
      const point = (x,y) => ({ x, y, z: 0, visibility: 1 })
      const data = window.standingFixture = Array.from({length: 33}, () => point(.5,.5))
      // Exercise real aggregation and server validation with nonconstant angles.
      window.varyShoulder = 1
      for (const side of [0, 1]) {
        const x = side ? .7 : .3
        data[7+side] = point(x,.1)
        data[11+side] = point(x,.25)
        data[23+side] = point(x,.5)
        data[25+side] = point(x,.7)
        data[27+side] = point(x,.9)
        data[31+side] = point(x+.1,.9)
      }
    })()`)
    const panel = 'document.querySelector(".standing-live-values")'
    const ready = (count: number) => waitFor(panel + '?.querySelectorAll("li").length === ' + count +
      ' && !' + panel + '.innerText.includes("Unavailable")')
    await clickText('Start Camera')
    await ready(8)
    for (const count of [8, 8, 5, 5]) {
      await ready(count)
      await clickText('Start 3-second countdown')
      await text('Timed hold complete')
      await waitFor('!document.body.innerText.includes("Timed hold complete")')
    }
    await visible('.execution-review-list .standing-saved')
    expect(await evaluate('document.querySelectorAll(".standing-saved li").length')).toBe(26)
    await evaluate(`(() => {
      const field = document.querySelector(".execution-review-step textarea")
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, "Synthetic review")
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await clickText('Save review')
    await waitFor('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Approve and finalize" && !button.disabled)')
    await clickText('Approve and finalize')
    await visible('a[href="/patients/c915e72d-4c79-4d86-b345-f9dfdd4f5c2a/assessment"]')
    const current = executions()[0]
    expect(current.finalized).toBe(true)
    const rows = current.results as import('../features/assessment/executionState').AssessmentStepResult[]
    expect(rows[0].observation).toBe('Synthetic review')
    expect(rows.map(row => row.standing_measurements?.measurements.length)).toEqual([8, 8, 5, 5])
    expect(rows[0].standing_measurements!.measurements[0].quality.median_absolute_deviation).toBeGreaterThan(0)
    expect(rows.every(row => row.standing_measurements?.measurements.every(m => m.value !== null))).toBe(true)
    if (process.env.PHYSIO_TEST_DATABASE_URL) replaySaved()
    await send('Page.navigate', { url: origin + '/history/' + current.id })
    await visible('.assessment-details .standing-saved')
    await text('Synthetic review')
    if (process.env.PHYSIO_TEST_DATABASE_URL) {
      await visible('.assessment-comparison-table')
      expect(await evaluate('Array.from(document.querySelectorAll(".assessment-comparison-table tbody tr")).filter(row => row.innerText.includes("Experimental") && row.lastElementChild.textContent === "0.0\u00b0").length')).toBe(26)
      await clickText('Preview Report')
      await visible('.report-document')
      await text('standing-image-plane-v1')
      await text('Synthetic review')
    }
    expect(failures).toEqual([])
  } finally {
    server.close()
    if (connection) {
      connection.socket.send(JSON.stringify({ id: 99999, method: 'Browser.close' }))
      connection.socket.close()
    } else child.kill()
    if (child.exitCode == null) await Promise.race([once(child, 'exit'), delay(2500)])
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  }
}, 120000)

it.skipIf(!browser)('exercises patient workflows, responsive layouts and privacy in Chromium', async () => {
  const { server, origin, clinicianPassword } = await serveClinicalFixture({ authenticated: false, empty: true })
  const profile = mkdtempSync(join(tmpdir(), 'physio-empty-workspace-'))
  const child = spawn(browser!, ['--headless', '--no-first-run', '--disable-extensions', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const failures: string[] = []
  const cameraTest = { enabled: false, directory: true }
  let connection: Awaited<ReturnType<typeof connect>> | undefined
  try {
    connection = await connect(profile, origin, failures, cameraTest)
    const { send } = connection
    for (const domain of ['Page', 'Runtime', 'Network', 'DOMStorage']) await send(domain + '.enable')
    async function evaluate(expression: string) {
      const reply = await send('Runtime.evaluate', { expression, returnByValue: true })
      if (reply.exceptionDetails) throw new Error('Browser assertion failed: ' + expression)
      return reply.result.value
    }
    async function waitFor(expression: string, attempts = 100) {
      for (let i = 0; i < attempts; i++) {
        if (await evaluate(expression)) return
        await delay(25)
      }
      throw new Error('Timed out waiting for ' + expression)
    }
    const element = (selector: string) => 'document.querySelector(' + JSON.stringify(selector) + ')'
    const click = (selector: string) => evaluate(element(selector) + '.click()')
    // Exercise direct route navigation without a second browser process.
    const visit = (path: string) => evaluate(`(() => {
      const state = { idx: history.state.idx + 1, key: crypto.randomUUID(), usr: null };
      history.pushState(state, '', ${JSON.stringify(path)});
      window.dispatchEvent(new PopStateEvent('popstate', { state }));
    })()`)
    const visible = (selector: string) => waitFor(element(selector) + '?.getClientRects().length')
    const text = (value: string) => waitFor('document.body?.innerText.includes(' + JSON.stringify(value) + ')')
    async function fill(selector: string, value: string) {
      await evaluate(`(input => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, ${JSON.stringify(value)})
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
      })(${element(selector)})`)
    }
    async function key(key: string, code: number) {
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, text: key === 'Enter' ? '\r' : '',
      })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code })
    }
    async function layouts() {
      for (const [width, height] of [[320, 640], [360, 800], [390, 844], [768, 1024], [1024, 768], [1280, 720], [1440, 900]]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        expect(await evaluate('innerWidth')).toBe(width)
        expect(await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'),
          'horizontal overflow at ' + width).toBe(0)
      }
    }
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `navigator.mediaDevices.getUserMedia = () => { console.error('Unexpected camera request'); throw Error() }`,
    })
    await send('Page.navigate', { url: origin + '/login' })
    await visible('.login .sign-in')
    expect(await evaluate('location.pathname')).toBe('/login')
    await send('Page.navigate', { url: origin + '/' })
    await visible('.dashboard-message')
    await visible('.sidebar-profile-card')
    expect(await evaluate('document.querySelector(".sidebar-profile-copy h2").textContent')).toBe('Physiotherapist Profile')
    expect(await evaluate('document.querySelector(".sidebar-profile-action").textContent.trim()')).toBe('Sign In')
    expect(await evaluate('location.pathname')).toBe('/')
    expect(await evaluate(element('.metrics') + ' === null')).toBe(true)
    expect(await evaluate("document.body.innerText.includes('EXAMPLE-')")).toBe(false)
    expect(await evaluate(element('a[href^="/assessments"], .posture-links') + ' === null')).toBe(true)
    await layouts()
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false })
    expect(await evaluate('document.querySelector(".dashboard h1").getBoundingClientRect().top')).toBeLessThan(320)
    expect(await evaluate('getComputedStyle(document.querySelector(".sidebar nav")).display')).toBe('none')
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    for (const path of ['/assessments', '/assessments/standing', '/assessments/sitting', '/clinician/standing', '/clinician/sitting']) {
      await visit(path)
      await text('Page not found')
      expect(await evaluate('location.pathname')).toBe(path)
      expect(await evaluate(element('video') + ' === null')).toBe(true)
    }
    await click('nav a[href="/patients"]')
    await text('Sign in to view and manage patient records.')
    await click('a[href="/history"]')
    await text('Sign in to view clinical records.')
    await click('a[href="/reports"]')
    await text('Sign in to view clinical records.')
    await evaluate("history.replaceState(history.state, '', '/reports/EXAMPLE-6'); window.dispatchEvent(new PopStateEvent('popstate'))")
    await text('Sign in to view report details.')
    for (const path of ['/demo/patients', '/demo/patients/new']) {
      await visit(path)
      await text('Page not found')
    }
    for (const path of ['/patients/DEMO-001', '/patients/DEMO-001/edit',
      '/patients/DEMO-001/self-assessment', '/patients/DEMO-001/assessment']) {
      await visit(path)
      await text('Patient not found')
    }

    await visit('/login')
    await visible('#email')
    await fill('#email', 'doctor@example.test')
    await fill('#password', clinicianPassword)
    await click('button[type=submit]')
    await text('No patients yet')
    await layouts()
    await click('nav a[href="/"]')
    await text('No patients yet.')
    await text('No assessments yet.')
    expect(await evaluate('Array.from(document.querySelectorAll(".metrics dd"), field => field.textContent)'))
      .toEqual(['0', '0', '0'])
    for (const path of ['/history', '/reports']) {
      await visit(path)
      await text('No assessment records found.')
      expect(await evaluate('document.querySelector(".patient-table")')).toBeNull()
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false })
    await evaluate('document.querySelector(".menu-toggle").focus()')
    await waitFor('document.activeElement.matches(".menu-toggle")')
    await key('Enter', 13)
    await visible('nav')
    await key('Escape', 27)
    await waitFor('document.activeElement.matches(".menu-toggle[aria-expanded=false]")')
    expect(await evaluate('localStorage.length + sessionStorage.length')).toBe(0)
    expect(failures).toEqual([])
  } finally {
    server.close()
    if (connection) {
      connection.socket.send(JSON.stringify({ id: 99999, method: 'Browser.close' }))
      connection.socket.close()
    } else child.kill()
    if (child.exitCode == null) await Promise.race([once(child, 'exit'), delay(2500)])
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  }
}, 90000)

it.skipIf(!browser || !hasFullModel)('manages clinical patient records and completes their Full Assessment workflow', async () => {
  const { server, origin, executions, snapshotRequests, cobraRequests, modelRequests, captureCount, clinicianPassword, setReportPdf,
    addCompletedExecution } = await serveClinicalFixture()
  const profile = mkdtempSync(join(tmpdir(), 'physio-execution-'))
  const child = spawn(browser!, ['--headless', '--no-first-run', '--disable-extensions', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const failures: string[] = []
  const cameraTest = { enabled: true }
  let connection: Awaited<ReturnType<typeof connect>> | undefined
  const patientId = 'c915e72d-4c79-4d86-b345-f9dfdd4f5c2a'
  try {
    connection = await connect(profile, origin, failures, cameraTest)
    const { send } = connection
    for (const domain of ['Page', 'Runtime', 'Network', 'DOMStorage']) await send(domain + '.enable')
    const { evaluate, waitFor, visible, clickText, text, fill, installCamera } = clinicalControls(send)
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.standingFixture = null;',
    })
    await send('Page.navigate', { url: origin + '/' })
    await visible('.add-patient')
    await visible('.sidebar-profile-avatar')
    await visible('.sidebar-profile-email')
    expect(await evaluate('document.querySelector(".sidebar-profile").getAttribute("aria-label")')).toBe('Physiotherapist profile')
    expect(await evaluate('document.querySelector(".sidebar-profile-email").title')).toBe('doctor@example.test')
    expect(await evaluate('document.querySelector(".sidebar-profile-name").title')).toBe('Avery Taylor')
    expect(await evaluate('document.querySelector(".sidebar-profile input, .sidebar-profile form")')).toBeNull()
    for (const width of [320, 390, 900, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 850, deviceScaleFactor: 1, mobile: false })
      expect(await evaluate(`(() => {
        const card = document.querySelector('.sidebar-profile-card')
        const name = card.querySelector('.sidebar-profile-name')
        const email = card.querySelector('.sidebar-profile-email')
        const button = card.querySelector('button')
        const originalName = name.textContent
        const originalEmail = email.textContent
        name.textContent = 'Dr. Avery Taylor-Chandrasekhar'
        email.textContent = 'doctor.with.a.long.address@physiotherapy.example.test'
        const cardBounds = card.getBoundingClientRect()
        const emailBounds = email.getBoundingClientRect()
        const buttonBounds = button.getBoundingClientRect()
        const compact = cardBounds.height < 68 && emailBounds.right <= buttonBounds.left &&
          email.scrollWidth > email.clientWidth && getComputedStyle(email).textOverflow === 'ellipsis' &&
          buttonBounds.right <= cardBounds.right && button.textContent.trim() === 'Sign Out'
        name.textContent = originalName
        email.textContent = originalEmail
        return compact
      })()`), `profile layout at ${width}px`).toBe(true)
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false })
    await visible('.metrics')
    expect(await evaluate('Array.from(document.querySelectorAll(".metrics dd"), item => item.textContent)'))
      .toEqual(['1', '0', '0'])
    await clickText('Add Patient')
    await visible('#fullName')
    await clickText('Save Patient')
    await visible('#fullName-error')
    expect(await evaluate('document.activeElement.id')).toBe('fullName')
    await fill('#height', '0')
    await visible('#height-error')
    for (const [field, value] of Object.entries({ fullName: 'Registration Fixture', dateOfBirth: '1990-04-15',
      gender: 'Other', contactNumber: '+1 (202) 555-0100', height: '172.4', weight: '68.2',
      medicalHistory: 'Prior surgery', healthIssues: 'Reported shoulder stiffness', painLevel: '0/10 today' })) {
      await fill('#' + field, value)
    }
    await clickText('Save Patient')
    await text('Registration Fixture')
    await text('172.4 cm')
    await text('Reported shoulder stiffness')
    await text('No assessments recorded yet.')
    const registeredPath = await evaluate('location.pathname')
    expect(registeredPath).toMatch(/^\/patients\/[a-f0-9-]{36}$/)
    await send('Page.reload')
    await waitFor("performance.getEntriesByType('navigation')[0]?.type === 'reload'")
    await text('0/10 today')
    await clickText('Edit Patient')
    await visible('#painLevel')
    expect(await evaluate('document.querySelector("#medicalHistory").value')).toBe('Prior surgery')
    await fill('#fullName', 'Updated Registration Fixture')
    await fill('#weight', '69.5')
    await fill('#painLevel', '')
    await clickText('Save Changes')
    await text('Updated Registration Fixture')
    await text('69.5 kg')
    expect(await evaluate('location.pathname')).toBe(registeredPath)
    await clickText('Patients')
    await visible(`a[href="${registeredPath}"]`)
    await fill('.patient-filters select:first-of-type', 'Other')
    await fill('.patient-filters label:nth-child(3) select', 'without')
    await fill('.patient-search input', 'Updated Registration')
    await clickText('Search')
    await waitFor('document.querySelectorAll(".patient-table tbody tr").length === 1')
    await visible(`a[href="${registeredPath}"]`)
    await fill('.patient-search input', patientId.slice(0, 10))
    await clickText('Search')
    await text('No matching patients')
    await clickText('Clear filters')
    await visible(`a[href="/patients/${patientId}"]`)
    await fill('.patient-search input', patientId.slice(0, 10).toUpperCase())
    await clickText('Search')
    await waitFor('document.querySelectorAll(".patient-table tbody tr").length === 1')
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false })
    expect(await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)
    await send('Emulation.clearDeviceMetricsOverride')
    await evaluate(`document.querySelector('a[href="/patients/${patientId}"]').click()`)
    await visible(`a[href="/patients/${patientId}/assessment"]`)
    await clickText('Start New Assessment')
    await visible('#current-assessment-heading')
    await text('Pose Execution Session')
    await visible('.execution-media video[controls]')
    expect(await evaluate('document.querySelector(".execution-reference [aria-label=\\"Next pose\\"]").innerText'))
      .toContain('Posture Left View · 1 sec')
    expect(await evaluate('document.querySelector(".execution-pose-heading").innerText')).toContain('2 sec hold')
    expect(await evaluate('document.querySelector("nav[aria-label=\\"Main\\"]") === null')).toBe(true)
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false })
    expect(await evaluate('getComputedStyle(document.querySelector(".execution-reference")).position')).toBe('sticky')
    expect(await evaluate(`(() => {
      const camera = document.querySelector('.camera-surface').getBoundingClientRect()
      const guide = document.querySelector('.execution-reference').getBoundingClientRect()
      return camera.width > guide.width && camera.right < guide.left
    })()`)).toBe(true)
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
    expect(await evaluate('getComputedStyle(document.querySelector(".execution-reference")).position')).toBe('static')
    expect(await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)
    await send('Emulation.clearDeviceMetricsOverride')
    expect(await evaluate('document.querySelector(".camera-area button").disabled')).toBe(false)
    expect(await evaluate('document.querySelector(".camera-surface video").srcObject')).toBe(null)
    expect(await evaluate('document.querySelector(".execution-page").innerText')).not.toMatch(/consent|policy version/i)
    expect(captureCount()).toBe(0)
    expect(await evaluate('Array.from(document.querySelectorAll(".execution-step-list li span"), item => item.textContent.trim())'))
      .toEqual(['Cobra Pose · 2 sec', 'Posture Left View · 1 sec', 'Cervical Flexion · 1 sec', 'Chair Pose · 1 sec'])
    await clickText('End Session')
    await visible(`a[href="/patients/${patientId}/assessment"]`)
    expect(executions()).toHaveLength(0)
    expect(captureCount()).toBe(0)
    await clickText('Start New Assessment')
    await visible('#current-assessment-heading')

    await installCamera()
    await clickText('Start Camera')
    await waitFor('document.querySelector(".camera-surface video").videoWidth === 320')
    await text('No person detected')
    await text('Live Cobra measurements')
    await text('Unvalidated 2D geometric measurements')
    const cobraRows = 'Array.from(document.querySelectorAll("[aria-describedby=cobra-source] li"))'
    await waitFor(cobraRows + '.length === 6 && ' + cobraRows + '.every(row => row.innerText.includes("Unavailable"))')
    expect(await evaluate('document.querySelector("[aria-describedby=cobra-source] input").matches(":disabled")')).toBe(true)
    expect(await evaluate(cobraRows + '[0].innerText')).toContain('Select the camera-facing side.')
    if (hasLiteModel) {
      await fill('select[name="poseModel"]', 'lite')
      await text('No person detected')
      expect(modelRequests.slice(-2)).toEqual([modelAsset('full'), modelAsset('lite')])
      expect(await evaluate('window.testTracks.length')).toBe(1)
      await fill('select[name="poseModel"]', 'full')
      await text('No person detected')
      expect(await evaluate('window.testTracks[0].readyState')).toBe('live')
    }
    expect(await evaluate('Array.from(document.querySelectorAll("button")).find(button => button.textContent.trim() === "Start 3-second countdown").disabled')).toBe(true)
    await evaluate(`(() => {
      const point = (x, y, visibility = 1) => ({ x, y, z: 0, visibility });
      const landmarks = window.standingFixture = Array.from({ length: 33 }, () => point(.5, .5, 0));
      landmarks[11] = point(.2, .25);
      landmarks[13] = point(.2, .5);
      landmarks[15] = point(.35, .5);
      landmarks[23] = point(.45, .5);
      landmarks[25] = point(.7, .5);
      landmarks[27] = point(.7, .75);
      landmarks[31] = point(.85, .75);
    })()`)
    await waitFor('window.landmarkMarkers.length === 7 && window.skeletonLines > 0')
    expect(await evaluate('document.querySelector("[aria-describedby=cobra-source] input").matches(":disabled")')).toBe(true)
    expect(await evaluate('window.angleLabels')).toEqual([])
    const firstMarker = await evaluate('window.landmarkMarkers[0]')
    await evaluate('window.standingFixture[11].x = .25')
    await waitFor('window.landmarkMarkers[0]?.[0] > ' + firstMarker[0])
    await evaluate('window.standingFixture[11].x = .2')
    await evaluate(`document.querySelector('input[name=cobraCameraSide][value=left]').click()`)
    await waitFor(cobraRows + '.every(row => row.innerText.includes(" · Available"))')
    await waitFor('window.angleLabels.length === 6')
    expect(await evaluate('window.angleLabels')).toEqual(expect.arrayContaining(['L Elbow 90.0°', 'L Trunk 36.9°']))
    const playback = await send('Runtime.evaluate', {
      expression: 'document.querySelector(".execution-media video").play()',
      userGesture: true, awaitPromise: true,
    })
    expect(playback.exceptionDetails).toBeUndefined()
    await waitFor('document.querySelector(".execution-media video").currentTime > 0.1')
    expect(await evaluate(`(() => {
      const reference = document.querySelector('.execution-media video')
      const camera = document.querySelector('.camera-surface video')
      return !reference.paused && !reference.muted && camera.muted && camera.srcObject.active &&
        window.angleLabels.length === 6 && window.landmarkMarkers.length === 7
    })()`)).toBe(true)
    await clickText('Clear All')
    await waitFor('window.angleLabels.length === 0')
    await clickText('Select All')
    await waitFor('window.angleLabels.length === 6')
    await evaluate('window.standingFixture[15] = undefined')
    await waitFor(cobraRows + '[0].innerText.includes("A required landmark is missing.") && window.angleLabels.length === 5')
    await evaluate('window.standingFixture[15] = { x: .35, y: .5, z: 0, visibility: 1 }')
    await waitFor(cobraRows + '[0].innerText.includes(" · Available") && window.angleLabels.length === 6')
    await evaluate(`document.querySelector('input[name=cobraCameraSide][value=right]').click()`)
    await waitFor(cobraRows + '.every(row => row.innerText.includes("Unavailable")) && window.angleLabels.length === 0')
    await waitFor('window.landmarkMarkers.length === 7 && window.skeletonLines > 0')
    expect(await evaluate('window.testTracks.length')).toBe(1)

    await evaluate(`window.cobraPose = window.standingFixture;
      document.querySelector('input[name=cobraCameraSide][value=left]').click()`)
    await text('Person detected')
    await clickText('Start 3-second countdown')
    await visible('.execution-countdown')
    expect(await evaluate('document.querySelector(".execution-media video").paused')).toBe(false)
    await evaluate('window.standingFixture = []')
    await waitFor('!document.querySelector(".execution-countdown")')
    await text('Patient visibility is poor')
    await waitFor('window.landmarkMarkers.length === 0 && window.skeletonLines === 0')
    await evaluate('window.standingFixture = window.cobraPose')
    await waitFor('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Start 3-second countdown" && !button.disabled)')
    await clickText('Start 3-second countdown')
    await visible('.execution-timer')
    await clickText('Pause')
    const pausedAt = await evaluate('document.querySelector(".execution-timer").textContent')
    await delay(1100)
    expect(await evaluate('document.querySelector(".execution-timer").textContent')).toBe(pausedAt)
    await clickText('Resume')
    await waitFor(cobraRows + '.every(row => row.innerText.includes(" · Available"))')
    await evaluate('window.standingFixture = []')
    await text('Hold paused. Bring the patient back into view before resuming.')
    await waitFor(cobraRows + '.every(row => row.innerText.includes("Last valid reading")) && window.angleLabels.length === 0')
    await evaluate('window.standingFixture = window.cobraPose')
    await waitFor('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Resume" && !button.disabled)')
    await clickText('Resume')
    await text('Timed hold complete')
    await text('Tracking was interrupted or missing during the timed hold.')
    await clickText('Retake this assessment')
    await text('Person detected')
    await waitFor('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Start 3-second countdown" && !button.disabled)')
    expect(await evaluate(cobraRows + '.some(row => row.innerText.includes("Last valid reading"))')).toBe(false)
    await evaluate('window.standingFixture[15].visibility = 1')
    await waitFor(cobraRows + '.every(row => row.innerText.includes(" · Available"))')
    await clickText('Start 3-second countdown')
    await visible('.execution-timer')
    await waitFor(cobraRows + '.every(row => row.innerText.includes(" · Available"))')
    await waitFor('document.querySelector(".execution-timer").textContent === "00:01"')
    await clickText('Pause')
    await waitFor(cobraRows + '.every(row => row.innerText.includes("Last valid reading")) && window.angleLabels.length === 0')
    // Resume with too little time for another qualified window.
    await evaluate('window.freezeStandingVideo = true')
    await clickText('Resume')
    await text('Retry saving result')
    expect(cobraRequests).toHaveLength(1)
    await evaluate('window.freezeStandingVideo = false; window.standingFixture[15].visibility = 0')
    await clickText('Retry saving result')
    await text('Timed hold complete')
    await evaluate('window.standingFixture = Array.from({ length: 33 }, () => ({ x: .5, y: .5, z: 0, visibility: 1 }))')
    expect(cobraRequests[1]).toBe(cobraRequests[0])
    const savedCobra = JSON.parse(cobraRequests[0]).results[0].cobra_measurements
    expect(savedCobra.side).toBe('left')
    expect(Object.values(savedCobra.medians).map(value => Number(value).toFixed(1)))
      .toEqual(['90.0', '53.1', '143.1', '90.0', '90.0', '36.9'])
    await waitFor('document.querySelector("#current-assessment-heading").textContent === "Posture Left View"')
    await text('Configured guidance for the left view.')
    expect(await evaluate('document.querySelector(".execution-next-pose").innerText')).toContain('Cervical Flexion · 1 sec')
    expect(await evaluate('window.testTracks.length')).toBe(1)
    await waitFor('document.querySelector(".execution-media img")?.naturalWidth > 0')
    await clickText('Video')
    await visible('.execution-media video[controls]')
    await waitFor('document.querySelector(".execution-media-options button:disabled")?.textContent === "Video"')
    await waitFor('document.querySelector(".execution-media img")?.naturalWidth > 0')
    await waitFor('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Start 3-second countdown" && !button.disabled)')
    await evaluate(`(() => {
      const point = (x, y) => ({ x, y, z: 0, visibility: 1 });
      window.standingFixture[11] = point(.3, .3);
      window.standingFixture[12] = point(.6, .34);
      window.standingFixture[23] = point(.4, .65);
      window.standingFixture[24] = point(.7, .65);
      window.standingFixture[7] = point(.3, .15);
      window.standingFixture[25] = point(.4, .75);
      window.standingFixture[27] = point(.4, .9);
      window.standingFixture[31] = point(.3, .9);
    })()`)
    const panel = 'document.querySelector(".standing-live-values")'
    const allAngles = panel + '.querySelectorAll("li").length === 5 && !' + panel + '.innerText.includes("Unavailable")'
    await text('Unvalidated image-plane geometric proxies')
    await waitFor(allAngles)
    await clickText('Select All')
    await waitFor('window.angleLabels.length === 5')
    const readings = await evaluate('Array.from(' + panel + '.querySelectorAll("strong"), n => n.textContent)')
    expect(readings).toEqual(expect.arrayContaining(['-20.9°', '0.0°', '90.0°']))
    await evaluate('window.standingFixture[31].visibility = 0')
    await waitFor(panel + '.innerText.includes("Unavailable")')
    expect(await evaluate('window.angleLabels.length')).toBe(4)
    expect(await evaluate('window.angleLabels.join()')).not.toContain('Ankle')
    expect(await evaluate(panel + '.innerText.match(/Unavailable/g).length')).toBe(1)
    await evaluate('window.standingFixture[31].visibility = 1')
    await waitFor(allAngles)
    await evaluate('window.beforeLoss = window.standingFixture; window.standingFixture = []')
    await waitFor('!' + panel + '.innerText.includes("°")')
    expect(await evaluate('window.angleLabels')).toEqual([])
    await evaluate('window.standingFixture = window.beforeLoss')
    await waitFor(allAngles)
    await evaluate('window.freezeStandingVideo = true')
    await waitFor('!' + panel + '.innerText.includes("°")')
    expect(await evaluate('window.angleLabels')).toEqual([])
    await evaluate('window.freezeStandingVideo = false')
    await waitFor(allAngles)
    expect(await evaluate('window.testTracks.length')).toBe(1)
    await clickText('Start 3-second countdown')
    await visible('.execution-timer')
    await clickText('Pause')
    await waitFor('!' + panel + '.innerText.includes("°")')
    await clickText('Resume')
    await text('Retry saving result')
    await clickText('Retry saving result')
    await waitFor('document.querySelector("#current-assessment-heading").textContent === "Cervical Flexion"')
    expect(snapshotRequests[1]).toBe(snapshotRequests[0])
    await text('Cervical ROM: Unavailable')
    expect(await evaluate('window.angleLabels')).toEqual([])
    expect(await evaluate(panel)).toBeNull()
    expect(await evaluate('document.querySelector(".execution-live-readout .execution-measurements")')).toBeNull()
    expect(await evaluate('window.testTracks.length')).toBe(1)
    await waitFor('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Start 3-second countdown" && !button.disabled)')
    await clickText('Start 3-second countdown')
    await waitFor('document.querySelector("#current-assessment-heading").textContent === "Chair Pose"')
    expect(await evaluate('window.angleLabels')).toEqual([])
    expect(await evaluate(panel)).toBeNull()
    await text('No approved image or video has been added.')
    await text('Assessment review follows this pose.')
    await clickText('Skip this assessment')
    await text('Assessment skipped')
    await visible('.execution-review-list')
    await visible('.execution-review-list .standing-saved')
    expect(await evaluate('document.querySelector(".execution-review-counts").textContent.trim()'))
      .toBe('3 timed holds · 1 skipped · 0 incomplete')
    expect(await evaluate('Array.from(document.querySelectorAll(".execution-review-step:first-child .execution-measurements li"), row => row.textContent.split(" · ")[1])'))
      .toEqual(['90.0°', '53.1°', '143.1°', '90.0°', '90.0°', '36.9°'])
    expect(await evaluate('document.querySelectorAll(".execution-review-step")[1].querySelector(".execution-measurements").textContent'))
      .toMatch(/Trunk inclination · [\d.]+° \(unverified\)/)
    await evaluate(`(() => {
      const field = document.querySelector(".execution-review-step textarea");
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, "Reviewed note");
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await clickText('Save review')
    await waitFor('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Approve and finalize" && !button.disabled)')
    await clickText('Approve and finalize')
    await visible(`a[href="/patients/${patientId}/assessment"]`)
    let saved = executions()
    expect(saved).toHaveLength(1)
    expect(saved[0].status).toBe('completed')
    expect(saved[0].finalized).toBe(true)
    expect((saved[0].results as { observation: string }[])[0].observation).toBe('Reviewed note')
    expect((saved[0].results as { result_valid: boolean }[]).every(result => !result.result_valid)).toBe(true)
    const postureResults = saved[0].results as { preview_angles: Record<string, number> }[]
    expect(postureResults[0].preview_angles).toEqual({})
    expect(postureResults[1].preview_angles.trunk).toBeGreaterThan(0)
    expect(Object.keys(postureResults[1].preview_angles)).toEqual(['trunk'])
    expect(JSON.stringify(saved)).not.toMatch(/sharedObservationIds|standing-live|validSampleCount|timestampMs|frameSize|selectedAngles|observations":\[|landmarks":/)
    const frozen = JSON.parse(snapshotRequests[0]).results[1].standing_measurements
    expect(frozen).toMatchObject({ execution_id: saved[0].id, view: 'left-lateral', sequence: 2, attempt: 0 })
    expect(frozen.measurements).toHaveLength(5)
    expect(frozen.measurements.some((row: { value: number | null }) => row.value !== null)).toBe(true)
    expect(postureResults[1]).toMatchObject({ standing_measurements: frozen })
    expect(postureResults[2].preview_angles).toEqual({})
    expect(postureResults[3].preview_angles).toEqual({})
    expect((saved[0].results as { elapsed_seconds: number; detected_samples: number; attempts: number }[])[0]).toMatchObject({
      elapsed_seconds: 2, detected_samples: expect.any(Number), attempts: 1,
    })

    await text('Review finalized')
    await clickText('Start New Assessment')
    await visible('#current-assessment-heading')
    await text('Previous result')
    await clickText('Start Camera')
    await waitFor('document.querySelector(".camera-surface video")?.videoWidth === 320')
    await clickText('Stop Camera')
    await waitFor('window.testTracks.at(-1).readyState === "ended" && !document.querySelector(".camera-surface video").srcObject')
    await clickText('End Session')
    await visible('.execution-review-list')
    expect(await evaluate('document.querySelector(".execution-review-counts").textContent.trim()'))
      .toBe('0 timed holds · 0 skipped · 4 incomplete')
    await fill('.execution-review-list textarea', 'Initial review note')
    await clickText('Save review')
    await waitFor('Array.from(document.querySelectorAll("button")).some(button => button.textContent.trim() === "Save review" && !button.disabled)')
    expect((executions()[1].results as { observation: string }[])[0].observation).toBe('Initial review note')
    await clickText('← Back to patient profile')
    await visible(`a[href="/patients/${patientId}/assessment"]`)
    expect(captureCount()).toBe(0)
    await evaluate('document.querySelector(".patient-assessment-summary a").click()')
    await visible('.assessment-details textarea')
    await send('Page.reload')
    await waitFor("performance.getEntriesByType('navigation')[0]?.type === 'reload'")
    await visible('.assessment-details textarea')
    expect(await evaluate('document.querySelector(".assessment-details textarea").value')).toBe('Initial review note')
    await fill('.assessment-details textarea', 'Review reopened from history')
    await clickText('Approve and finalize')
    await text('Review finalized.')
    await text('Review reopened from history')
    saved = executions()
    expect(saved).toHaveLength(2)
    expect(saved[1].status).toBe('stopped')
    expect(saved[1].finalized).toBe(true)
    expect((saved[1].results as { result_valid: boolean }[]).every(result => !result.result_valid)).toBe(true)
    await clickText('View Patient Profile →')
    await visible('.patient-assessment-list li')
    expect(await evaluate('document.querySelector(".patient-assessment-list li").innerText')).toContain('Completed')
    await evaluate('document.querySelector(".patient-assessment-list li a").click()')
    await visible('.assessment-details')
    await text('Reviewed note')
    await visible('.assessment-details .standing-saved')
    await text('standing-image-plane-v1')
    await text('No earlier assessment')
    await clickText('View Patient Profile →')
    await visible('.patient-assessment-list li')
    await clickText('Patients')
    await visible(`a[href="/patients/${patientId}"]`)
    const savedCount = executions().filter(record => record.status !== 'in_progress').length
    await clickText('Dashboard')
    await waitFor(`document.querySelector(".metrics") && document.querySelectorAll(".metrics dd")[1].textContent === "${savedCount}"`)
    expect(await evaluate('document.querySelectorAll(".metrics dd")[0].textContent')).toBe('2')
    await clickText('Reports')
    await visible('.reports-page')
    await waitFor(`document.querySelectorAll(".reports-page tbody tr").length === ${savedCount}`)
    expect(await evaluate('document.querySelectorAll(".report-status").length')).toBe(savedCount)
    expect(await evaluate('document.body.innerText.includes("EXAMPLE-")')).toBe(false)
    await fill('#history-query', 'missing patient')
    await text('No matching assessments')
    await fill('#history-query', patientId)
    await waitFor(`document.querySelectorAll(".reports-page tbody tr").length === ${savedCount}`)
    await fill('#history-to', '2000-01-01')
    await text('No matching assessments')
    await clickText('Clear filters')
    await waitFor(`document.querySelectorAll(".reports-page tbody tr").length === ${savedCount}`)
    await text('Preview Report')
    await evaluate('document.querySelector(".reports-page tbody a").click()')
    await visible('.report-document')
    await text('Synthetic Patient')
    await text('Assessment results')
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false })
    expect(await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false })
    await evaluate('window.print = () => { window.reportPrintRequested = true; }')
    await clickText('Print Report')
    await waitFor('window.reportPrintRequested === true')
    await send('Emulation.setEmulatedMedia', { media: 'print' })
    expect(await evaluate('getComputedStyle(document.querySelector(".sidebar")).display')).toBe('none')
    expect(await evaluate('getComputedStyle(document.querySelector(".report-tools")).display')).toBe('none')
    const printed = await send('Page.printToPDF', { preferCSSPageSize: true })
    const printablePdf = Buffer.from(printed.data, 'base64')
    expect(printablePdf.subarray(0, 5).toString()).toBe('%PDF-')
    setReportPdf(printablePdf)
    await send('Emulation.setEmulatedMedia', { media: '' })
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: profile })
    const downloadedPath = join(profile, 'assessment-' + saved[1].id + '.pdf')
    await clickText('Download PDF')
    for (let attempt = 0; attempt < 100 && !existsSync(downloadedPath); attempt++) await delay(30)
    expect(readFileSync(downloadedPath)).toEqual(printablePdf)
    await clickText('History')
    await visible('.history-page')
    function historyRows(count: number) {
      return waitFor(`document.querySelectorAll(".history-page tbody tr").length === ${count}`)
    }
    await historyRows(savedCount)
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false })
    expect(await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 850, deviceScaleFactor: 1, mobile: false })
    await fill('#history-query', 'missing patient')
    await text('No matching assessments')
    await fill('#history-query', 'SYnTHetic')
    await historyRows(savedCount)
    await fill('#history-query', patientId)
    await historyRows(savedCount)
    await fill('#history-kind', 'standing')
    await text('No matching assessments')
    await fill('#history-kind', 'full')
    await fill('#history-from', '2099-01-01')
    await text('No matching assessments')
    await fill('#history-to', '2000-01-01')
    await text('From date must be on or before To date.')
    await clickText('Clear filters')
    await historyRows(savedCount)
    await fill('#history-status', 'completed')
    await historyRows(1)
    expect(await evaluate('document.querySelector(".history-status").textContent')).toBe('Completed')
    await fill('#history-status', 'pending-review')
    await text('No matching assessments')
    await fill('#history-status', 'incomplete')
    await historyRows(1)
    expect(await evaluate('document.querySelector(".history-status").textContent')).toBe('Incomplete')
    await evaluate('document.querySelector(".history-page tbody a").click()')
    await visible('.assessment-details')
    await text('Assessment Details')
    await text('Previous vs Current Assessment')
    await visible('.assessment-comparison-table tbody tr')
    expect(await evaluate('document.querySelectorAll(".experimental-comparison td").length')).toBe(15)
    await text('Not recorded or incompatible')
    expect(await evaluate('Array.from(document.querySelectorAll(".assessment-comparison-table .standard-comparison td"), cell => cell.textContent)'))
      .toEqual([expect.stringContaining(postureResults[1].preview_angles.trunk.toFixed(1).replace(/\.0$/, '') + '°'),
        'Unavailable', 'Unavailable'])
    await evaluate('document.querySelector("button.sidebar-profile-action").click()')
    await visible('.login .sign-in')
    expect(await evaluate('Array.from(document.querySelectorAll(".login label, .login button"), item => item.textContent)'))
      .toEqual(['Email', 'Password', 'Sign In'])
    await fill('#email', 'doctor@example.test')
    await fill('#password', clinicianPassword)
    await clickText('Sign In')
    await visible('.sidebar-profile-email')
    expect(await evaluate('document.querySelector(".sidebar-profile-name").textContent')).toBe('Avery Taylor')
    expect(await evaluate('document.querySelector(".sidebar-profile-email").textContent')).toBe('doctor@example.test')
    const original = String(saved[0].id)
    const stopped = String(saved[1].id)
    const another = addCompletedExecution(original, 0)
    const newest = addCompletedExecution(original, 4)
    await visible(`a[href="/patients/${patientId}"]`)
    await evaluate(`document.querySelector('a[href="/patients/${patientId}"]').click()`)
    await visible('#comparison-first')
    expect(await evaluate('Array.from(document.querySelector("#comparison-first").options, option => option.value)'))
      .toEqual([`full:${newest}`, `full:${another}`, `full:${original}`])
    expect(await evaluate('document.querySelector("#comparison-first").innerHTML')).not.toContain(stopped)
    await fill('#comparison-first', `full:${original}`)
    await clickText('Compare Assessments')
    await text('Comparison report')
    await text('Not performed in previous assessment')
    await fill('#comparison-first', `full:${another}`)
    await waitFor('!document.querySelector(".patient-comparison-preview")')
    await clickText('Compare Assessments')
    await text('4.0°')
    expect(await evaluate('Array.from(document.querySelectorAll(".comparison-pair a"), link => link.getAttribute("href"))'))
      .toEqual([`/reports/${another}?kind=full`, `/reports/${newest}?kind=full`])
    expect(await evaluate('document.querySelectorAll(".comparison-image").length')).toBe(2)
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false })
    expect(await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBe(0)
    const comparisonFile = join(profile, `assessment-comparison-${another}-${newest}.pdf`)
    await clickText('Download Comparison PDF')
    for (let attempt = 0; attempt < 100 && !existsSync(comparisonFile); attempt++) await delay(30)
    expect(readFileSync(comparisonFile)).toEqual(printablePdf)
    await clickText('Open previous report')
    await visible('.report-document')
    await text('Posture Assessment Report')
    expect(failures).toEqual([])
  } finally {
    server.close()
    if (connection) {
      connection.socket.send(JSON.stringify({ id: 99999, method: 'Browser.close' }))
      connection.socket.close()
    } else child.kill()
    if (child.exitCode == null) await Promise.race([once(child, 'exit'), delay(2500)])
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
  }
}, 90000)
})
