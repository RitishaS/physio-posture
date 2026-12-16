import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPoseLandmarkerSession } from '../../shared/pose/poseLandmarker'

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: vi.fn() },
  PoseLandmarker: { createFromOptions: vi.fn() },
}))

const resolveFileset = vi.mocked(FilesetResolver.forVisionTasks)
const createLandmarker = vi.mocked(PoseLandmarker.createFromOptions)
const close = vi.fn()
const landmarker = { close } as unknown as PoseLandmarker
const fetchModel = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.resetAllMocks()
  resolveFileset.mockResolvedValue({ wasmLoaderPath: 'loader', wasmBinaryPath: 'binary' })
  createLandmarker.mockResolvedValue(landmarker)
  fetchModel.mockImplementation(async () => new Response(new Uint8Array([1, 2, 3])))
  vi.stubGlobal('fetch', fetchModel)
})

afterEach(() => vi.unstubAllGlobals())

describe('Pose Landmarker initialization', () => {
  it('uses local assets and initializes GPU for one person in VIDEO mode', async () => {
    const lease = createPoseLandmarkerSession().acquire()
    await expect(lease.ready).resolves.toBe('GPU')
    expect(resolveFileset).toHaveBeenCalledWith('/mediapipe/wasm')
    expect(fetchModel).toHaveBeenCalledWith('/mediapipe/pose_landmarker_full.task', { signal: expect.any(AbortSignal) })
    expect(createLandmarker).toHaveBeenCalledExactlyOnceWith(
      { wasmLoaderPath: 'loader', wasmBinaryPath: 'binary' },
      {
        baseOptions: { delegate: 'GPU', modelAssetBuffer: new Uint8Array([1, 2, 3]) },
        runningMode: 'VIDEO',
        numPoses: 1,
      },
    )
    lease.release()
    await Promise.resolve()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('falls back to CPU with the same model bytes', async () => {
    createLandmarker.mockRejectedValueOnce(new Error('GPU unavailable'))
    const lease = createPoseLandmarkerSession().acquire()
    await expect(lease.ready).resolves.toBe('CPU')
    expect(createLandmarker.mock.calls.map(([, options]) => options.baseOptions?.delegate))
      .toEqual(['GPU', 'CPU'])
    expect(createLandmarker.mock.calls[0][1].baseOptions?.modelAssetBuffer)
      .toBe(createLandmarker.mock.calls[1][1].baseOptions?.modelAssetBuffer)
    expect(fetchModel).toHaveBeenCalledTimes(1)
    lease.release()
  })

  it('reports a missing model before attempting either delegate', async () => {
    fetchModel.mockResolvedValueOnce(new Response(null, { status: 404 }))
    const lease = createPoseLandmarkerSession().acquire()
    await expect(lease.ready).rejects.toThrow('Could not load Pose Landmarker Full: HTTP 404')
    expect(createLandmarker).not.toHaveBeenCalled()
    lease.release()
  })

  it('reports runtime resolution failures', async () => {
    resolveFileset.mockRejectedValueOnce(new Error('Runtime unavailable'))
    const lease = createPoseLandmarkerSession().acquire()
    await expect(lease.ready).rejects.toThrow('Could not resolve the MediaPipe runtime: Runtime unavailable')
    expect(fetchModel).not.toHaveBeenCalled()
    lease.release()
  })

  it('reports errors from both delegates when neither can start', async () => {
    createLandmarker.mockRejectedValueOnce(new Error('GPU unavailable'))
      .mockRejectedValueOnce(new Error('WASM unavailable'))
    const lease = createPoseLandmarkerSession().acquire()
    await expect(lease.ready).rejects.toThrow('GPU: GPU unavailable. CPU: WASM unavailable')
    lease.release()
  })

  it('reuses initialization through Strict Mode effect cleanup and setup', async () => {
    const session = createPoseLandmarkerSession()
    const first = session.acquire()
    first.release()
    const second = session.acquire()
    await expect(Promise.all([first.ready, second.ready])).resolves.toEqual(['GPU', 'GPU'])
    expect(createLandmarker).toHaveBeenCalledTimes(1)
    expect(close).not.toHaveBeenCalled()

    second.release()
    const third = session.acquire()
    await expect(third.ready).resolves.toBe('GPU')
    expect(createLandmarker).toHaveBeenCalledTimes(1)
    expect(close).not.toHaveBeenCalled()
    third.release()
    third.release()
    await Promise.resolve()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('closes an instance that resolves after the final release', async () => {
    let finish!: (instance: PoseLandmarker) => void
    createLandmarker.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const lease = createPoseLandmarkerSession().acquire()
    await vi.waitFor(() => expect(createLandmarker).toHaveBeenCalledTimes(1))
    lease.release()
    await Promise.resolve()
    expect(close).not.toHaveBeenCalled()
    finish(landmarker)
    await expect(lease.ready).resolves.toBe('GPU')
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('closes Full before initializing Lite and uses Lite for both delegate attempts', async () => {
    const session = createPoseLandmarkerSession()
    const full = session.acquire()
    await full.ready
    const lite = session.acquire('lite')
    expect(full.getLandmarker()).toBeUndefined()
    const liteClose = vi.fn()
    const liteModel = { close: liteClose } as unknown as PoseLandmarker
    createLandmarker.mockImplementationOnce(async () => {
      expect(close).toHaveBeenCalledOnce()
      throw new Error('GPU unavailable')
    }).mockResolvedValueOnce(liteModel)
    await expect(lite.ready).resolves.toBe('CPU')
    expect(fetchModel.mock.calls.map(([url]) => url)).toEqual([
      '/mediapipe/pose_landmarker_full.task', '/mediapipe/pose_landmarker_lite.task',
    ])
    expect(createLandmarker.mock.calls.map(([, options]) => options.baseOptions?.delegate)).toEqual(['GPU', 'GPU', 'CPU'])
    expect(lite.getLandmarker()).toBe(liteModel)
    full.release()
    lite.release()
    await Promise.resolve()
    expect(liteClose).toHaveBeenCalledOnce()
  })

  it('waits for in-progress creation, closes the stale instance, and skips intermediate selections', async () => {
    let finish!: (instance: PoseLandmarker) => void
    createLandmarker.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const session = createPoseLandmarkerSession()
    const first = session.acquire('full')
    await vi.waitFor(() => expect(createLandmarker).toHaveBeenCalledOnce())
    const intermediate = session.acquire('lite')
    const skipped = expect(intermediate.ready).rejects.toMatchObject({ name: 'AbortError' })
    const latest = session.acquire('full')
    expect(fetchModel.mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(createLandmarker).toHaveBeenCalledOnce()

    const latestClose = vi.fn()
    const latestModel = { close: latestClose } as unknown as PoseLandmarker
    createLandmarker.mockImplementationOnce(async () => {
      expect(close).toHaveBeenCalledOnce()
      return latestModel
    })
    finish(landmarker)
    await first.ready
    await skipped
    await expect(latest.ready).resolves.toBe('GPU')
    expect(first.getLandmarker()).toBeUndefined()
    expect(intermediate.getLandmarker()).toBeUndefined()
    expect(latest.getLandmarker()).toBe(latestModel)
    expect(fetchModel.mock.calls.map(([url]) => url)).toEqual([
      '/mediapipe/pose_landmarker_full.task', '/mediapipe/pose_landmarker_full.task',
    ])
    first.release()
    intermediate.release()
    latest.release()
    await Promise.resolve()
    expect(latestClose).toHaveBeenCalledOnce()
  })

  it('skips CPU fallback for a superseded GPU attempt and can recover from a selected-model error', async () => {
    let fail!: (error: Error) => void
    createLandmarker.mockReturnValueOnce(new Promise((_, reject) => { fail = reject }))
    const session = createPoseLandmarkerSession()
    const full = session.acquire()
    const stale = expect(full.ready).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(createLandmarker).toHaveBeenCalledOnce())
    fetchModel.mockResolvedValueOnce(new Response(null, { status: 404 }))
    const lite = session.acquire('lite')
    const missing = expect(lite.ready).rejects.toThrow('Could not load Pose Landmarker Lite: HTTP 404')
    fail(new Error('GPU failed'))
    await stale
    await missing
    expect(createLandmarker).toHaveBeenCalledOnce()
    full.release()
    lite.release()
    const replacement = session.acquire()
    await expect(replacement.ready).resolves.toBe('GPU')
    replacement.release()
    await Promise.resolve()
    expect(close).toHaveBeenCalledOnce()
  })

  it('does not initialize a replacement when the previous model cannot close', async () => {
    close.mockImplementationOnce(() => { throw new Error('close failed') })
    const session = createPoseLandmarkerSession()
    const full = session.acquire()
    await full.ready
    const lite = session.acquire('lite')
    await expect(lite.ready).rejects.toThrow('Could not release the previous Pose Landmarker')
    expect(full.getLandmarker()).toBeUndefined()
    expect(createLandmarker).toHaveBeenCalledOnce()
    full.release()
    lite.release()
  })
})
