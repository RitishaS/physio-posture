import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type ViteDevServer } from 'vite'
import { expect, it, vi } from 'vitest'
import { clinicApiTarget } from './vite.config'

it('uses the local clinician API URL for the Vite proxy and allows a process override', async () => {
  const envDirectory = await mkdtemp(join(tmpdir(), 'physio-vite-env-'))
  try {
    vi.stubEnv('PHYSIO_DEV_API_TARGET', undefined)
    expect(clinicApiTarget('test', envDirectory)).toBe('http://127.0.0.1:8000')
    await writeFile(join(envDirectory, '.env.local'), 'PHYSIO_DEV_API_TARGET=http://127.0.0.1:8001\n')
    expect(clinicApiTarget('test', envDirectory)).toBe('http://127.0.0.1:8001')
    vi.stubEnv('PHYSIO_DEV_API_TARGET', 'http://127.0.0.1:8002')
    expect(clinicApiTarget('test', envDirectory)).toBe('http://127.0.0.1:8002')
  } finally {
    vi.unstubAllEnvs()
    await rm(envDirectory, { recursive: true, force: true })
  }
})

it('serves the app entry dependencies and MediaPipe from the application base URL', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'physio-vite-test-'))
  let server: ViteDevServer | undefined
  try {
    server = await createServer({
      base: '/clinic/',
      cacheDir,
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, ws: false, watch: null },
    })
    await server.listen()
    const origin = server.resolvedUrls?.local[0]
    if (!origin) throw new Error('Vite did not publish a local test URL')

    const document = await fetch(origin, { headers: { Accept: 'text/html', 'If-None-Match': '*' } })
    expect(document.status).toBe(200)
    expect(document.headers.get('content-security-policy')).toBe("connect-src 'self'")
    await document.body?.cancel()

    const entry = await fetch(new URL('src/main.tsx', origin))
    expect(entry.status).toBe(200)
    const imports = [...(await entry.text()).matchAll(/from\s+["']([^"']+)["']/g)]
    for (const name of ['react-dom_client.js', 'react-router.js', 'react_jsx-dev-runtime.js']) {
      const dependency = imports.find(([, path]) => new URL(path, origin).pathname.endsWith(`/${name}`))?.[1]
      if (!dependency) throw new Error(`Could not find the development import for ${name}`)
      const response = await fetch(new URL(dependency, origin))
      expect(response.status, name).toBe(200)
      await response.body?.cancel()
    }

    const preview = await fetch(new URL('src/features/assessment/livePosePreview.ts', origin))
    expect(preview.status).toBe(200)
    const landmarkerPath = (await preview.text()).match(/from\s+["']([^"']+\/poseLandmarker\.ts)["']/)?.[1]
    if (!landmarkerPath) throw new Error('Could not resolve the shared pose source')
    const landmarker = await fetch(new URL(landmarkerPath, origin))
    expect(landmarker.status).toBe(200)
    const visionPath = (await landmarker.text()).match(/from\s+["']([^"']+\/vision_bundle\.mjs[^"']*)["']/)?.[1]
    if (!visionPath) throw new Error('The pose source must use the packaged MediaPipe module')
    const vision = await fetch(new URL(visionPath, origin))
    expect(vision.status).toBe(200)
    expect(await vision.text()).toContain('as PoseLandmarker')

    const selfAssessment = await fetch(new URL('src/features/self-assessment/selfAssessment.ts', origin))
    const catalogPath = (await selfAssessment.text()).match(/from\s+["']([^"']+\/static_posture_catalog\.json[^"']*)["']/)?.[1]
    if (!catalogPath) throw new Error('Could not resolve the self-assessment catalog')
    const catalog = await fetch(new URL(catalogPath, origin))
    expect(catalog.status).toBe(200)
    expect(await catalog.text()).toContain('Cobra Pose')

    const runtime = new URL('mediapipe/wasm/', origin)
    const loader = await fetch(new URL('vision_wasm_internal.js', runtime), { method: 'HEAD' })
    expect(loader.status).toBe(200)
    expect(loader.headers.get('content-type')).toBe('text/javascript')

    const binary = await fetch(new URL('vision_wasm_internal.wasm', runtime))
    expect(binary.status).toBe(200)
    expect(binary.headers.get('content-type')).toBe('application/wasm')
    expect(new Uint8Array(await binary.arrayBuffer()).subarray(0, 4)).toEqual(new Uint8Array([0, 97, 115, 109]))

    const missing = await fetch(new URL('package.json', runtime), { headers: { Accept: 'application/json' } })
    expect(missing.status).toBe(404)
    await missing.body?.cancel()
  } finally {
    try {
      await server?.close()
    } finally {
      await rm(cacheDir, { recursive: true, force: true })
    }
  }
}, 20_000)
