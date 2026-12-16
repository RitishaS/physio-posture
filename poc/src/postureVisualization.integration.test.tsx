/// <reference types="node" />
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { build } from 'vite'
import { expect, it } from 'vitest'

// Runs inside a clean browser profile. Keep this function self-contained.
async function exercisePreview() {
  const wait = () => new Promise(resolve => setTimeout(resolve, 20))
  const check = (ok: unknown, message: string) => {
    if (!ok) throw new Error(message)
  }
  for (let i = 0; i < 100 && !document.querySelector('canvas'); i++) await wait()
  const canvas = document.querySelector('canvas')!
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  const video = document.querySelector('video')!
  let pending: VideoFrameRequestCallback | undefined
  let frame = 0
  Object.defineProperties(video, {
    srcObject: { writable: true, value: null },
    videoWidth: { value: 640 }, videoHeight: { value: 480 }, readyState: { value: 4 },
  })
  video.requestVideoFrameCallback = callback => { pending = callback; return 1 }
  video.cancelVideoFrameCallback = () => { pending = undefined }
  navigator.mediaDevices.getUserMedia = async () => {
    const track = Object.assign(new EventTarget(), { readyState: 'live', stop() { this.readyState = 'ended' } })
    return { getVideoTracks: () => [track], getTracks: () => [track] } as unknown as MediaStream
  }
  const points = Array.from({ length: 33 }, (_, i) => ({
    x: 0.26 + i * 0.006 + (i % 2) * 0.25, y: 0.08 + i * 0.026, visibility: 1, z: 0,
  }))
  Object.assign(window, { points })
  let legacy = false
  let markers = 0
  for (const key of ['fillText', 'fillRect', 'setLineDash', 'arc', 'clearRect'] as const) {
    const original = context[key]
    Object.assign(context, { [key]: (...args: unknown[]) => {
      if (key === 'clearRect') { legacy = false; markers = 0 }
      else if (key === 'arc' && args[4] === 2 * Math.PI && args[3] === 0) markers++
      else legacy = true
      return Reflect.apply(original, context, args)
    } })
  }
  function select(name: string, value: string) {
    const control = document.querySelector<HTMLSelectElement>('[name="' + name + '"]')!
    control.value = value
    check(control.value === value, name + ' missing ' + value)
    control.dispatchEvent(new Event('change', { bubbles: true }))
  }
  function toggle(name: string, checked: boolean) {
    const control = document.querySelector<HTMLInputElement>('[name="' + name + '"]')!
    if (control.checked !== checked) control.click()
  }
  async function camera(action: string) {
    Array.from(document.querySelectorAll('button')).find(b => b.textContent === action + ' Camera')!.click()
    await wait()
  }
  function tick() {
    const next = pending
    pending = undefined
    if (!next) throw new Error('No scheduled frame ' + frame)
    next(0, { presentedFrames: ++frame } as VideoFrameCallbackMetadata)
  }
  function pixels() {
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data
    const colors = new Set<number>()
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 255) colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2])
    }
    return colors
  }
  function verify(count: number, guides: boolean, highlights: boolean) {
    const colors = pixels()
    const info = ' at frame ' + frame
    check(!canvas.hidden && !legacy && !colors.has(0x48f2db), 'Legacy or hidden overlay' + info)
    check(markers === count && colors.has(0xa855f7), 'Unexpected skeleton ' + markers + info)
    check(colors.has(0x22c55e) === guides, 'Reference mismatch' + info)
    check(colors.has(0xef4444) === highlights, 'Deviation mismatch' + info)
  }

  for (const mode of ['standing', 'sitting']) {
    select('visualizationMode', mode)
    await wait()
    check(document.querySelector('#active-visualization')?.textContent?.includes('View required'), 'Missing prompt')
    if (!frame) await camera('Start')
    tick()
    verify(10, false, false)
    for (const view of ['front', 'rear', 'left_side', 'right_side']) {
      select('visualizationView', view)
      const count = view.endsWith('side') ? 5 : 10
      for (const guides of [false, true]) {
        for (const highlights of [false, true]) {
          toggle('referenceLines', guides)
          toggle('deviationLines', highlights)
          await wait()
          verify(count, guides, highlights)
          tick()
          verify(count, guides, highlights)
          tick()
          verify(count, guides, highlights)
        }
      }
    }
  }
  select('movementCase', 'neutral_standing')
  select('cameraView', 'front')
  await wait()
  tick()
  verify(5, true, true)
  await camera('Stop')
  check(!pending && !pixels().size, 'Stop left a frame visible')
  await camera('Start')
  tick()
  verify(5, true, true)
  select('poseModel', 'lite')
  await wait()
  tick()
  verify(5, true, true)
  points[26].visibility = 0.01
  points.length = 28
  tick()
  verify(3, true, true)
  select('visualizationMode', 'general')
  await wait()
  tick()
  check(pixels().has(0x48f2db) && legacy, 'General Movement did not return')
  await camera('Stop')
}

const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome',
].find(path => path && existsSync(path))

it.skipIf(!browser)('renders all 32 static combinations through React, detection and browser canvas', async () => {
  // Bundle the real entry point in memory. Only the model source is replaced.
  const output = await build({
    configFile: false, logLevel: 'silent', publicDir: false,
    resolve: { dedupe: ['@mediapipe/tasks-vision'] },
    build: { write: false, rolldownOptions: { input: 'src/main.tsx' } },
    plugins: [{
      name: 'synthetic-pose',
      load(id) {
        if (id.endsWith('/poseLandmarker.ts')) return `
          export const defaultPoseModel = 'full'
          export const poseModels = { full: {label:'Full'}, lite: {label:'Lite'} }
          export function createPoseLandmarkerSession() {
            const model = { detectForVideo: () => ({ landmarks: [window.points] }) }
            return { acquire: () => ({
              ready: Promise.resolve('CPU'), getLandmarker: () => model, release() {}
            }) }
          }`
      },
    }],
  })
  if (!('output' in output)) throw new Error('Expected one browser bundle')
  const script = output.output.find(item => item.type === 'chunk' && item.isEntry)
  const css = output.output.find(item => item.fileName.endsWith('.css'))
  if (script?.type !== 'chunk' || css?.type !== 'asset') throw new Error('Missing preview assets')
  const server = createServer((request, response) => {
    if (request.url === '/app.js') {
      response.setHeader('Content-Type', 'text/javascript')
      response.end(script.code)
      return
    }
    response.setHeader('Content-Type', 'text/html')
    response.end(`<!doctype html><style>${css.source}</style><div id="root"></div>
      <script type="module" src="/app.js"></script>
      <script type="module">(${exercisePreview.toString()})().then(
        () => document.body.textContent = 'PASS',
        error => document.body.textContent = String(error)
      )</script>`)
  })
  const profile = mkdtempSync(join(tmpdir(), 'poc-overlay-'))
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No test server')
    const { stdout } = await promisify(execFile)(browser!, [
      '--headless', '--no-first-run', '--disable-background-networking', '--disable-extensions',
      '--user-data-dir=' + profile, '--virtual-time-budget=10000', '--dump-dom',
      'http://127.0.0.1:' + address.port,
    ], { timeout: 30000, windowsHide: true })
    expect(stdout.match(/<body>([\s\S]*?)<\/body>/)?.[1]?.slice(0, 300)).toBe('PASS')
  } finally {
    server.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}, 45000)
