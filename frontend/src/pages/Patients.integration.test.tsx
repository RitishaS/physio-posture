/// <reference types="node" />
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'vite'
import { expect, it } from 'vitest'

const browser = [process.env.CHROME_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome']
  .find(path => path && existsSync(path))
const poseAssets = new Map([
  ['mediapipe/pose_landmarker_full.task', 'application/octet-stream'],
  ['mediapipe/wasm/vision_wasm_internal.js', 'text/javascript'],
  ['mediapipe/wasm/vision_wasm_internal.wasm', 'application/wasm'],
  ['mediapipe/wasm/vision_wasm_module_internal.js', 'text/javascript'],
  ['mediapipe/wasm/vision_wasm_module_internal.wasm', 'application/wasm'],
])
const pocPublic = new URL('../../../poc/public/', import.meta.url)
const hasFullModel = existsSync(new URL('mediapipe/pose_landmarker_full.task', pocPublic))
const normalPoseDiagnostics = /^(Graph (successfully started running|finished closing successfully)\.|I\d{4} .* gl_context\.cc:\d+\] GL version: .+|W\d{4} .* gl_context\.cc:\d+\] OpenGL error checking is disabled|I\d{4} .* gl_context_webgl\.cc:\d+\] Successfully destroyed WebGL context with handle \d+|INFO: Created TensorFlow Lite XNNPACK delegate for CPU\.)$/

// Serve an in-memory production build on a fresh origin so browser storage starts empty.
async function serveDemo() {
  const output = await build({ logLevel: 'silent', build: { write: false } })
  if (!('output' in output)) throw new Error('Expected a single build')
  const server = createServer((request, response) => {
    const path = request.url?.slice(1) ?? ''
    response.setHeader('Content-Security-Policy', "connect-src 'self'")
    const type = poseAssets.get(path)
    if (type) {
      const asset = new URL(path, pocPublic)
      if (!existsSync(asset)) return response.writeHead(404).end()
      response.setHeader('Content-Type', type)
      return response.end(readFileSync(asset))
    }
    const file = output.output.find(item => item.fileName === (path.startsWith('assets/') ? path : 'index.html'))
    if (!file) return response.writeHead(404).end()
    response.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' :
      path.endsWith('.css') ? 'text/css' : path.endsWith('.woff2') ? 'font/woff2' : 'text/html')
    response.end(file.type === 'chunk' ? file.code : file.source)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No test origin')
  return { origin: 'http://127.0.0.1:' + address.port, server }
}

// Only connect to the new headless test profile, never an existing user browser.
async function connect(profile: string, origin: string, failures: string[], cameraTest: { enabled: boolean }) {
  const portFile = join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 200 && !existsSync(portFile); i++) await delay(50)
  const port = Number(readFileSync(portFile, 'utf8').split('\n')[0])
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
        if (target.origin !== origin || method !== 'GET' ||
          (['Fetch', 'XHR', 'Ping'].includes(params.type) && !expectedPose)) failures.push('Unexpected request: ' + target.origin + target.pathname)
      }
    }
    if (method === 'Network.responseReceived' && params.response.status >= 400 &&
      !(cameraTest.enabled && !hasFullModel && params.response.status === 404 &&
        params.response.url === origin + '/mediapipe/pose_landmarker_full.task')) failures.push('HTTP error')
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

it.skipIf(!browser)('exercises patient workflows, responsive layouts and privacy in Chromium', async () => {
  const { server, origin } = await serveDemo()
  const profile = mkdtempSync(join(tmpdir(), 'physio-demo-'))
  const child = spawn(browser!, ['--headless', '--no-first-run', '--disable-extensions', '--disable-background-networking',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' })
  const failures: string[] = []
  const cameraTest = { enabled: false }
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
    const visible = (selector: string) => waitFor(element(selector) + '?.getClientRects().length')
    const text = (value: string) => waitFor('document.body.innerText.includes(' + JSON.stringify(value) + ')')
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
    async function layouts(assessment = false) {
      for (const [width, height] of [[320, 640], [360, 800], [390, 844], [768, 1024], [1024, 768], [1280, 720], [1440, 900]]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        expect(await evaluate('innerWidth')).toBe(width)
        expect(await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'),
          'horizontal overflow at ' + width).toBe(0)
        if (assessment) {
          const [w, h, gap] = await evaluate(`(() => {
            const preview = document.querySelector('.camera-surface').getBoundingClientRect()
            const measurements = document.querySelector('.measurement-selector').getBoundingClientRect()
            return [preview.width, preview.height, measurements.top - preview.bottom]
          })()`)
          expect(w / h).toBeCloseTo(16 / 9, 2)
          expect(gap).toBeGreaterThan(0)
        }
      }
    }
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `navigator.mediaDevices.getUserMedia = () => { console.error('Unexpected camera request'); throw Error() }`,
    })
    await send('Page.navigate', { url: origin })
    await visible('.metrics')
    expect(await evaluate("document.querySelector('.metrics dd').textContent")).toBe('8')
    const recent = await evaluate("document.querySelector('.recent tbody').innerText")
    const recentPath = await evaluate("document.querySelector('.recent tbody a').pathname")
    await click('.recent tbody a')
    await visible('.assessment-details')
    expect(await evaluate('location.pathname')).toBe(recentPath)
    await layouts()
    await click('a[href="/history"]')
    await visible('.history-page')
    const records = () => evaluate('Array.from(document.querySelectorAll(".history-page tbody tr"), row => row.innerText)')
    const originalHistory = await records()
    expect(originalHistory).toHaveLength(12)
    await layouts()
    await fill('#history-query', 'asha')
    await text('2 assessments')
    await fill('#history-query', 'demo-001')
    await fill('#history-mode', 'sitting')
    await text('1 assessment')
    const singleDay = await evaluate(`(() => {
      const d = new Date(document.querySelector('tbody time').dateTime)
      return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
    })()`)
    await fill('#history-from', singleDay)
    await fill('#history-to', singleDay)
    expect(await records()).toHaveLength(1)
    await fill('#history-to', '2000-01-01')
    await visible('#range-error')
    await click('.history-filters button')
    await fill('#history-query', 'no match')
    await text('No matching assessments')
    await click('.history-filters button')
    expect(await records()).toEqual(originalHistory)
    await click('a[href="/history/EXAMPLE-6"]')
    await visible('.assessment-details')
    await click('.assessment-details a[href="/reports/EXAMPLE-6"]')
    await visible('.report-document')
    await text('Asha Mehta')
    await text('Sitting Posture')
    await text('EXAMPLE-6')
    await layouts()
    expect(await evaluate('document.querySelectorAll(".report-tools button:disabled").length')).toBe(3)
    await click('.report-preview a[href="/reports"]')
    await visible('.reports-page')
    await layouts()
    expect(await records()).toHaveLength(12)
    expect(await evaluate('document.querySelectorAll(".report-status").length')).toBe(12)
    const timestamps = await evaluate('Array.from(document.querySelectorAll("tbody time"), t => t.dateTime)')
    expect(timestamps).toEqual([...timestamps].sort().reverse())
    for (const mode of ['standing', 'sitting']) {
      await fill('#history-mode', mode)
      expect(await records()).toHaveLength(6)
    }
    await fill('#history-query', 'asha')
    await text('1 assessment')
    await fill('#history-query', 'DEMO-001')
    await fill('#history-from', singleDay)
    await fill('#history-to', singleDay)
    expect(await records()).toHaveLength(1)
    await fill('#history-to', '2000-01-01')
    await visible('#range-error')
    await click('.history-filters button')
    await fill('#history-query', 'no match')
    await text('No matching assessments')
    await click('.history-filters button')
    expect(await records()).toHaveLength(12)
    await evaluate('document.querySelector(".history-filters button").focus()')
    await key('Tab', 9)
    await waitFor('document.activeElement.matches(".reports-page tbody a")')
    expect(await evaluate('getComputedStyle(document.activeElement).outlineStyle')).toBe('solid')
    const reportPath = await evaluate('document.activeElement.pathname')
    await key('Enter', 13)
    await visible('.report-document')
    expect(await evaluate('location.pathname')).toBe(reportPath)
    await evaluate("history.replaceState(history.state, '', '/reports/missing'); window.dispatchEvent(new PopStateEvent('popstate'))")
    await text('Assessment not found')
    await click('main a')
    await visible('.reports-page')
    await click('a[href="/reports/EXAMPLE-6"]')
    await visible('.report-document')
    await click('.report-preview a[href="/history/EXAMPLE-6"]')
    await visible('.assessment-details')
    await click('.assessment-details a[href="/patients/DEMO-001"]')
    await visible('.profile')
    await click('tbody a[href="/history/EXAMPLE-12"]')
    await visible('.assessment-details')
    expect(await evaluate('location.pathname')).toBe('/history/EXAMPLE-12')
    await evaluate("history.replaceState(history.state, '', '/history/unknown'); window.dispatchEvent(new PopStateEvent('popstate'))")
    await text('Assessment not found')
    await click('main a')
    await visible('.history-page')
    await click('nav a[href="/"]')
    await visible('.metrics')
    const chooser = '.assessment-patient select'
    const checked = (selector: string) => evaluate(
      'Array.from(document.querySelectorAll(' + JSON.stringify(selector + ' input:checked') + '), x => x.name)')
    const previewButton = '.assessment-actions button:first-child'
    async function review(expectedDraft = false) {
      await evaluate(element(previewButton) + '.focus()')
      await key('Enter', 13)
      await visible('#observation')
      await waitFor('document.activeElement.id === "review-heading"')
      expect(await evaluate('document.querySelector("#observation").value.length > 0')).toBe(expectedDraft)
      expect(await evaluate('document.querySelector("#observation").maxLength')).toBe(2000)
      expect(await evaluate('document.querySelector(".demo-review button:last-child").disabled')).toBe(true)
      await text('Assessment date: Not recorded')
    }
    async function backFromReview() {
      await click('.demo-review button:first-child')
      await waitFor('document.activeElement === ' + element(previewButton))
    }
    async function draft() {
      await review()
      await fill('#observation', 'Temporary demo draft')
      await backFromReview()
    }
    async function expectDefaults(patientId: string) {
      await text('Demo patient ' + patientId)
      await text('Front view')
      expect(await checked('.visualization')).toEqual(['skeleton'])
      expect(await checked('.measurement-options')).toEqual([])
      expect(await evaluate('Array.from(document.querySelectorAll(".assessment-consent dd"), x => x.textContent)'))
        .toEqual(['Not recorded', 'Not recorded'])
    }
    // Change only the route, retaining the same patient and React root to exercise the mode key.
    async function switchMode(mode: 'Standing' | 'Sitting') {
      await evaluate(`history.replaceState(history.state, '', '/assessments/${mode.toLowerCase()}');
        window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))`)
      await text(mode + ' Posture Assessment')
      await expectDefaults('DEMO-001')
    }
    async function dirtyWorkspace() {
      await click('input[value=right]')
      await click('input[name=trunk]')
      await click('input[name=mirror]')
      await click('input[name=skeleton]')
      await text('Right Side view')
      expect(await checked('.measurement-options')).toEqual(['trunk'])
      expect(await checked('.visualization')).toEqual(['mirror'])
    }
    await click('a[href="/assessments/standing"]')
    await visible(chooser)
    expect(await evaluate(element(previewButton) + '.disabled')).toBe(true)
    expect(await evaluate(element(chooser) + '.value')).toBe('')
    await layouts(true)
    await fill(chooser, 'DEMO-001')
    await text('Demo patient DEMO-001')
    expect(await evaluate(element(chooser) + '.selectedOptions[0].textContent')).toContain('Asha Mehta')
    expect(await checked('.visualization')).toEqual(['skeleton'])
    expect(await checked('.measurement-options')).toEqual([])
    await evaluate(element(chooser) + '.focus()')
    await key('Tab', 9)
    await waitFor('document.activeElement.matches("input[value=front]")')
    expect(await evaluate('getComputedStyle(document.activeElement.nextElementSibling).outlineStyle')).toBe('solid')
    await key('ArrowRight', 39)
    await text('Back view')
    await click('input[name=hip]')
    await click('input[name=shoulder]')
    expect(await checked('.measurement-options')).toEqual(['shoulder', 'hip'])
    await click('.measurement-selector button:first-child')
    await text('3 selected')
    await review()
    await layouts()
    expect(await evaluate('document.querySelectorAll(".review-summary tbody tr").length')).toBe(3)
    expect(await evaluate('Array.from(document.querySelectorAll(".review-summary td"), x => x.textContent)'))
      .toEqual(Array(6).fill('Unavailable'))
    await key('Tab', 9)
    expect(await evaluate('document.activeElement.id')).toBe('observation')
    await fill('#observation', 'Temporary demo draft')
    await backFromReview()
    await click('input[name=mirror]')
    await review(true)
    await backFromReview()
    await click('input[name=mirror]')
    await click('input[value=front]')
    await click('input[value=back]')
    await draft()
    await click('input[name=hip]')
    await click('input[name=hip]')
    await review()
    await backFromReview()
    expect(await evaluate('Array.from(document.querySelectorAll(".measurement-selector dd"), x => x.textContent)'))
      .toEqual(['Unavailable', 'Unavailable', 'Unavailable'])
    await layouts(true)
    await click('input[value=left]')
    await click('input[name=mirror]')
    await click('input[name=reference]')
    await click('input[name=deviation]')
    await click('input[name=skeleton]')
    await text('Left Side view')
    expect(await checked('.measurement-options')).toEqual(['trunk'])
    expect(await checked('.visualization')).toEqual(['reference', 'deviation', 'mirror'])
    await click('input[value=front]')
    expect(await checked('.measurement-options')).toEqual(['trunk'])
    await click('.measurement-selector button:last-child')
    expect(await checked('.measurement-options')).toEqual([])
    await click('input[value=right]')
    await click('input[name=trunk]')
    await draft()
    await fill(chooser, 'DEMO-002')
    await text('Demo patient DEMO-002')
    await review()
    await text('No measurements selected')
    await backFromReview()
    await text('Front view')
    expect(await checked('.visualization')).toEqual(['skeleton'])
    expect(await checked('.measurement-options')).toEqual([])
    expect(await evaluate('history.state.usr')).toBe('DEMO-002')
    await click('.assessment-actions a')
    await text('Rohan Das')
    await click('nav a[href="/"]')
    await visible('.metrics')
    expect(await evaluate("Array.from(document.querySelectorAll('.metrics dd'), x => x.textContent).slice(0,2)")).toEqual(['8','12'])
    await click('a[href="/assessments/sitting"]')
    await visible(chooser)
    expect(await evaluate(element(chooser) + '.value')).toBe('')
    await fill(chooser, 'DEMO-001')
    await expectDefaults('DEMO-001')
    await click('input[name=hip]')
    await review()
    await layouts()
    expect(await evaluate('document.querySelector(".review-summary tbody").rows.length')).toBe(1)
    await text('Hip alignment')
    await backFromReview()
    await click('input[name=hip]')
    const views = ['front', 'back', 'left', 'right']
    const bilateral = (view: string) => view === 'front' || view === 'back'
    const all = ['shoulder', 'hip', 'trunk']
    for (const from of views) {
      for (const to of views) {
        await click('input[value=' + from + ']')
        await click('.measurement-selector button:first-child')
        expect(await checked('.measurement-options')).toEqual(bilateral(from) ? all : ['trunk'])
        await click('input[value=' + to + ']')
        const expected = bilateral(from) && bilateral(to) ? all : ['trunk']
        expect(await checked('.measurement-options')).toEqual(expected)
        expect(await evaluate('Array.from(document.querySelectorAll(".measurement-options input"), x => x.name)'))
          .toEqual(bilateral(to) ? all : ['trunk'])
        expect(await evaluate('Array.from(document.querySelectorAll(".measurement-selector dd"), x => x.textContent)'))
          .toEqual(expected.map(() => 'Unavailable'))
        await click('.measurement-selector button:last-child')
        expect(await checked('.measurement-options')).toEqual([])
      }
    }
    await click('input[value=front]')
    await click('input[name=hip]')
    await click('input[name=shoulder]')
    expect(await checked('.measurement-options')).toEqual(['shoulder', 'hip'])
    await layouts(true)
    await dirtyWorkspace()
    await fill(chooser, 'DEMO-002')
    await expectDefaults('DEMO-002')
    await click('.assessment-actions a')
    await text('Rohan Das')
    await click('nav a[href="/"]')
    await visible('.metrics')
    expect(await evaluate("Array.from(document.querySelectorAll('.metrics dd'), x => x.textContent).slice(0,2)")).toEqual(['8','12'])
    await click('nav a[href="/history"]')
    await visible('.history-page')
    expect(await records()).toEqual(originalHistory)
    await click('nav a[href="/reports"]')
    await visible('.reports-page')
    await click('a[href="/reports/EXAMPLE-6"]')
    await visible('.report-document')
    expect(await evaluate('document.querySelector(".report-document").innerText.includes("Temporary demo draft")')).toBe(false)
    await text('Physiotherapist observations')
    await click('nav a[href="/history"]')
    await visible('.history-page')
    expect(await records()).toEqual(originalHistory)
    await click('nav a[href="/"]')
    await visible('.metrics')
    expect(await evaluate("document.querySelector('.recent tbody').innerText")).toBe(recent)
    await click('.add-patient')
    await visible('#fullName')
    await layouts()
    await click('button[type=submit]')
    await visible('#fullName-error')
    expect(await evaluate('document.activeElement.id')).toBe('fullName')
    await key('Tab', 9)
    expect(await evaluate('document.activeElement.id')).toBe('dateOfBirth')
    expect(await evaluate('getComputedStyle(document.activeElement).outlineStyle')).toBe('solid')
    await fill('#fullName', 'Demo Person')
    await fill('#dateOfBirth', '1990-06-10')
    await fill('#gender', 'Other')
    await fill('#contactNumber', '+1 (202) 555-0100')
    await fill('#email', 'test@example.com')
    await fill('#medicalHistory', 'Synthetic history')
    await fill('#presentingComplaint', 'Synthetic complaint')
    await evaluate('(() => { const f = document.querySelector("form"); f.requestSubmit(); f.requestSubmit() })()')
    await text('DEMO-009')
    await text('No assessments yet')
    await text('Synthetic history')
    await text('Synthetic complaint')
    await text('Other')
    await layouts()
    await click('nav a[href="/reports"]')
    await visible('.reports-page')
    expect(await records()).toHaveLength(12)
    await click('a[href="/reports/EXAMPLE-1"]')
    await visible('.report-document')
    await click('nav a[href="/patients"]')
    await visible('.roster')
    await click('a[href="/patients/DEMO-009"]')
    await text('Synthetic history')
    await click('nav a[href="/"]')
    await visible('.metrics')
    expect(await evaluate("Array.from(document.querySelectorAll('.metrics dd'), x => x.textContent).slice(0,2)")).toEqual(['9','12'])
    await click('nav a[href="/patients"]')
    await visible('input[type=search]')
    await layouts()
    await fill('input', 'none-found')
    await text('No matching patients')
    await click('.patient-clear')
    await fill('input', 'demo person')
    await visible('a[href="/patients/DEMO-009"]')
    expect(await evaluate('document.querySelectorAll("tbody tr").length')).toBe(1)
    await fill('input', 'demo-001')
    await visible('a[href="/patients/DEMO-001"]')
    await click('a[href="/patients/DEMO-001"]')
    await visible('.profile')
    const history = await evaluate('document.querySelector("tbody").innerText')
    await click('a[href$="/edit"]')
    await visible('#fullName')
    await layouts()
    await fill('#fullName', 'Unsaved')
    await click('form a')
    await text('Asha Mehta')
    await click('a[href$="/edit"]')
    await visible('#fullName')
    expect(await evaluate('document.querySelector("#fullName").value')).toBe('Asha Mehta')
    await fill('#fullName', 'Edited Demo')
    await click('button[type=submit]')
    await text('Edited Demo')
    expect(await evaluate('document.querySelector("tbody").innerText')).toBe(history)
    for (const mode of ['standing', 'sitting']) {
      await click('button[aria-controls="assessment-choice"]')
      await visible('#assessment-choice')
      await layouts()
      await click('a[href="/assessments/' + mode + '"]')
      await text('Demo patient DEMO-001')
      expect(await evaluate('window.history.state.usr')).toBe('DEMO-001')
      expect(await evaluate('location.pathname + location.search')).toBe('/assessments/' + mode)
      expect(await evaluate(element(chooser) + '.selectedOptions[0].textContent')).toContain('Edited Demo')
      await expectDefaults('DEMO-001')
      if (mode === 'standing') {
        await dirtyWorkspace()
        await draft()
        await switchMode('Sitting')
        await dirtyWorkspace()
        await draft()
        await switchMode('Standing')
        await dirtyWorkspace()
        await review()
        await backFromReview()
        await click('input[value=front]')
        await click('input[name=trunk]')
      }
      await click('input[name=trunk]')
      await click('.back')
      await text('Edited Demo')
      expect(await evaluate('document.querySelector("tbody").innerText')).toBe(history)
    }
    await click('nav a[href="/patients"]')
    await visible('.roster')
    await click('a[href="/patients/new"]')
    await visible('#fullName')
    await fill('#fullName', 'Cancelled')
    await click('form a')
    await visible('.roster')
    expect(await evaluate('document.querySelectorAll("tbody tr").length')).toBe(9)
    await click('a[href="/patients/DEMO-009"]')
    await visible('.profile')
    await click('button[aria-controls="assessment-choice"]')
    await visible('#assessment-choice')
    await click('a[href="/assessments/sitting"]')
    await text('Demo patient DEMO-009')
    await draft()
    await click('.assessment-actions a')
    await visible('.profile')
    await click('button[aria-controls="assessment-choice"]')
    await visible('#assessment-choice')
    await click('a[href="/assessments/sitting"]')
    await text('Demo patient DEMO-009')
    await draft()
    await click('nav a[href="/history"]')
    await visible('.history-page')
    expect(await records()).toHaveLength(12)
    await evaluate('window.history.back()')
    await text('Demo patient DEMO-009')
    await review()
    await fill('#observation', 'x'.repeat(2001))
    expect(await evaluate('document.querySelector("#observation").value.length')).toBe(2000)
    await send('Page.reload')
    await text('Patient not found')
    expect(await evaluate(element(chooser) + '.value')).toBe('')
    await fill(chooser, 'DEMO-001')
    await expectDefaults('DEMO-001')
    await review()
    await fill('#observation', 'Temporary demo draft')
    await send('Page.reload')
    await visible(previewButton)
    await review()
    await backFromReview()
    await click('.back')
    await visible('.profile')
    await click('nav a[href="/patients"]')
    await visible('.roster')
    expect(await evaluate('document.querySelectorAll("tbody tr").length')).toBe(8)
    await text('Asha Mehta')
    await click('a[href="/patients/new"]')
    await visible('#fullName')
    await fill('#fullName', 'Long demo name '.repeat(8))
    await fill('#dateOfBirth', '1990-01-01')
    await click('button[type=submit]')
    await visible('.profile')
    await click('button[aria-controls="assessment-choice"]')
    await visible('#assessment-choice')
    await click('a[href="/assessments/standing"]')
    await text('Demo patient DEMO-009')
    await layouts(true)
    await send('Page.reload')
    await text('Patient not found')
    expect(await evaluate(element(chooser) + '.value')).toBe('')
    await fill(chooser, 'DEMO-001')
    await text('Demo patient DEMO-001')

    cameraTest.enabled = true
    const startCamera = '.camera-area button:first-child'
    const stopCamera = '.camera-area button:last-child'
    await evaluate(`navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError') }`)
    await click(startCamera)
    await text('Camera access was blocked')
    expect(await evaluate(element(startCamera) + '.disabled')).toBe(false)

    await evaluate(`(() => {
      window.testTracks = []
      navigator.mediaDevices.getUserMedia = async ({ audio, video }) => {
        if (audio !== false || !video) throw new Error('Expected video only')
        const source = document.createElement('canvas')
        source.width = 320
        source.height = 240
        const context = source.getContext('2d')
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, 320, 240)
        const stream = source.captureStream(12)
        const track = stream.getVideoTracks()[0]
        window.testTracks.push(track)
        const timer = setInterval(() => {
          if (track.readyState !== 'live') { clearInterval(timer); return }
          context.fillRect(0, 0, 320, 240)
        }, 90)
        return stream
      }
    })()`)

    const live = 'document.querySelector(".camera-surface video").videoWidth === 320'
    const released = 'window.testTracks.at(-1).readyState === "ended"'
    await click(startCamera)
    await waitFor(live)
    if (hasFullModel) {
      await waitFor('document.querySelector(".camera-area [role=status]").textContent.includes("No person detected")', 400)
    }
    await click('input[name=mirror]')
    expect(await evaluate('document.querySelector(".camera-surface video").classList.contains("camera-mirrored")')).toBe(true)
    await click(stopCamera)
    await waitFor(released + ' && document.querySelector(".camera-surface video").srcObject === null')

    await click(startCamera)
    await waitFor(live)
    await fill(chooser, 'DEMO-002')
    await waitFor(released)
    await text('Demo patient DEMO-002')
    await fill(chooser, 'DEMO-001')
    await text('Demo patient DEMO-001')

    await click(startCamera)
    await waitFor(live)
    await switchMode('Sitting')
    await waitFor(released)
    await click(startCamera)
    await waitFor(live)
    await review()
    await waitFor(released)
    await backFromReview()
    expect(await evaluate('document.querySelector(".camera-surface video").srcObject')).toBe(null)

    await click('.back')
    await visible('.profile')
    await click('nav a[href="/patients"]')
    await visible('.roster')
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false })
    const tree = await send('Accessibility.getFullAXTree')
    const roles = tree.nodes.map((node: { role: { value: string } }) => node.role.value)
    expect(roles).toEqual(expect.arrayContaining(['table', 'columnheader', 'rowheader', 'cell']))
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
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}, 60000)
