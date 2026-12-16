import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { PoseLandmarkerResult } from '@mediapipe/tasks-vision'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createPoseDetection, idlePoseDiagnostics } from '../../shared/pose/poseDetection'
import { createPoseLandmarkerSession } from '../../shared/pose/poseLandmarker'

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: vi.fn() },
  PoseLandmarker: { createFromOptions: vi.fn() },
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const landmarks = [
  { x: 0.2, y: 0.4, z: -0.1, visibility: 0.3 },
  { x: 0.3, y: 0.5, z: -0.2, visibility: 0.8 },
]
const worldLandmarks = [{ x: 1, y: 2, z: 3, visibility: 0.4 }]

function poseResult(found = true, world = true): PoseLandmarkerResult {
  return {
    landmarks: found ? [landmarks] : [],
    worldLandmarks: found && world ? [worldLandmarks] : [],
    close: vi.fn(),
  }
}

function setup() {
  const detection = createPoseDetection()
  onTestFinished(() => detection.stop())
  const callbacks = new Map<number, (frame: number) => void>()
  let nextId = 0
  function enqueue(callback: (frame: number) => void) {
    callbacks.set(++nextId, callback)
    return nextId
  }
  const cancel = vi.fn((id: number) => { callbacks.delete(id) })
  const video = {
    readyState: 2,
    videoWidth: 640,
    videoHeight: 480,
    currentTime: 0,
    requestVideoFrameCallback: (callback: VideoFrameRequestCallback) =>
      enqueue((presentedFrames) => callback(0, { presentedFrames } as VideoFrameCallbackMetadata)),
    cancelVideoFrameCallback: cancel,
  }
  function takeFrame() {
    const [id, callback] = callbacks.entries().next().value!
    callbacks.delete(id)
    return callback
  }
  const detectForVideo = vi.fn((_video: HTMLVideoElement, _timestamp: number) => poseResult())
  const model = { detectForVideo }
  const camera = { active: true }
  const getLandmarker = vi.fn((): typeof model | undefined => model)
  const onDiagnostics = vi.fn()
  const source = {
    video: video as unknown as HTMLVideoElement,
    getLandmarker,
    isCameraActive: () => camera.active,
    onDiagnostics,
  }
  return {
    detection, callbacks, enqueue, cancel, video, takeFrame, camera, source,
    model, detectForVideo, getLandmarker, onDiagnostics,
    frame: (id: number) => takeFrame()(id),
  }
}

describe('Pose detection', () => {
  it('expires only after 1500 ms without a distinct frame and waits for fresh inference', () => {
    vi.useFakeTimers()
    const s = setup()
    const complete = vi.fn()
    const onPose = vi.fn()
    s.detection.start({ ...s.source, onPose, onInferenceStart: () => complete })
    s.frame(1)
    vi.advanceTimersByTime(1000)
    s.frame(2)
    vi.advanceTimersByTime(1499)
    s.frame(2)
    expect(s.detection.getLatestPose()).toBeDefined()
    const stale = s.takeFrame()
    vi.advanceTimersByTime(1)
    expect(s.detection.getLatestPose()).toBeUndefined()
    expect(s.onDiagnostics).toHaveBeenLastCalledWith({ ...idlePoseDiagnostics, status: 'waiting' })
    vi.advanceTimersByTime(3000)
    expect(onPose).toHaveBeenCalledTimes(3)
    stale(3)
    expect(s.callbacks.size).toBe(1)
    s.frame(2)
    expect(complete).toHaveBeenCalledTimes(2)
    s.detectForVideo.mockReturnValueOnce(poseResult(false))
    s.frame(4)
    expect(s.detection.getLatestPose()).toBeUndefined()
    s.frame(5)
    expect(s.detection.getLatestPose()?.landmarks).toBe(landmarks)
    s.detection.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not process frozen animation fallback frames after a stall', () => {
    vi.useFakeTimers()
    const s = setup()
    s.source.video.requestVideoFrameCallback = undefined!
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => s.enqueue(callback))
    vi.stubGlobal('cancelAnimationFrame', s.cancel)
    s.detection.start(s.source)
    s.frame(1)
    vi.advanceTimersByTime(1500)
    s.frame(2)
    expect(s.detection.getLatestPose()).toBeUndefined()
    s.video.currentTime = 2
    s.frame(3)
    expect(s.detectForVideo).toHaveBeenCalledTimes(2)
    s.detection.stop()
  })

  it('rejects obsolete watchdogs across repeated mute events and session replacement', () => {
    vi.useFakeTimers()
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const s = setup()
    const track = Object.assign(new EventTarget(), { muted: false, readyState: 'live' })
    s.detection.start({ ...s.source, tracks: [track as MediaStreamTrack] })
    s.frame(1)
    const stale = timers.mock.calls.at(-1)![0] as () => void
    track.muted = true
    track.dispatchEvent(new Event('mute'))
    track.dispatchEvent(new Event('mute'))
    expect(s.callbacks.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    track.muted = false
    track.dispatchEvent(new Event('unmute'))
    track.dispatchEvent(new Event('unmute'))
    expect(s.callbacks.size).toBe(1)
    s.frame(2)
    stale()
    expect(s.detection.getLatestPose()).toBeDefined()
    const previous = timers.mock.calls.at(-1)![0] as () => void
    s.detection.stop()
    expect(vi.getTimerCount()).toBe(0)
    s.detection.start(s.source)
    s.frame(1)
    previous()
    expect(s.callbacks.size).toBe(1)
    expect(s.detection.getLatestPose()).toBeDefined()
    s.detection.stop()
  })

  it('reports completed no-pose separately from clears, failed calls and stale callbacks', () => {
    const s = setup()
    const complete = vi.fn()
    const onInferenceStart = vi.fn(() => complete)
    const onInterrupted = vi.fn()
    const onPose = vi.fn()
    const source = { ...s.source, onInferenceStart, onInterrupted, onPose }
    s.detection.start(source)
    s.detectForVideo.mockReturnValueOnce(poseResult(false))
    s.frame(1)
    expect(complete).toHaveBeenCalledExactlyOnceWith(undefined, expect.any(Number), expect.any(Number))
    const stale = s.takeFrame()
    s.detection.stop()
    expect(onPose).toHaveBeenLastCalledWith(undefined)
    s.detection.start(source)
    stale(2)
    expect(onInferenceStart).toHaveBeenCalledOnce()
    s.detectForVideo.mockImplementationOnce(() => { throw new Error('failed inference') })
    s.frame(2)
    expect(complete).toHaveBeenCalledOnce()
    expect(onInterrupted).toHaveBeenCalledExactlyOnceWith('inference_error')
  })

  it('waits for an active camera, a leased model and usable video data', () => {
    const s = setup()
    s.camera.active = false
    s.detection.start(s.source)
    s.camera.active = true
    s.getLandmarker.mockReturnValueOnce(undefined)
    s.detection.start(s.source)
    expect(s.callbacks.size).toBe(0)

    s.video.readyState = 1
    s.detection.start(s.source)
    s.frame(1)
    s.video.readyState = 2
    s.video.videoWidth = 0
    s.frame(2)
    expect(s.detectForVideo).not.toHaveBeenCalled()
    expect(s.onDiagnostics.mock.calls.map(([value]) => value.status)).toEqual(['waiting'])
    s.video.videoWidth = 640
    s.frame(3)
    expect(s.detectForVideo).toHaveBeenCalledTimes(1)
  })

  it('preserves landmark indices and visibility and clears an empty result', () => {
    const s = setup()
    s.detectForVideo.mockReturnValueOnce(poseResult(true, false))
    s.detectForVideo.mockReturnValueOnce(poseResult(true))
    s.detectForVideo.mockReturnValueOnce(poseResult(false))
    s.detection.start(s.source)
    s.frame(1)
    expect(s.detection.getLatestPose()?.landmarks).toBe(landmarks)
    expect(s.detection.getLatestPose()?.worldLandmarks).toBeUndefined()
    expect(s.onDiagnostics).toHaveBeenLastCalledWith({
      status: 'detecting', personDetected: true, landmarkCount: 2, fps: 0,
      inference: expect.objectContaining({ completedCount: 1, sampleCount: 1 }),
    })
    s.frame(2)
    expect(s.detection.getLatestPose()?.worldLandmarks).toBe(worldLandmarks)
    s.frame(3)
    expect(s.detection.getLatestPose()).toBeUndefined()
    expect(s.onDiagnostics).toHaveBeenLastCalledWith({
      ...idlePoseDiagnostics, status: 'no-person',
      inference: expect.objectContaining({ completedCount: 3, sampleCount: 3 }),
    })
  })

  it('skips duplicate video frames and measures FPS from completed calls', () => {
    const s = setup()
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
    s.detection.start(s.source)
    s.frame(1)
    clock.mockReturnValue(300)
    s.frame(1)
    clock.mockReturnValue(600)
    s.frame(2)
    expect(s.detectForVideo).toHaveBeenCalledTimes(2)
    expect(s.onDiagnostics).toHaveBeenCalledTimes(3)
    expect(s.onDiagnostics).toHaveBeenLastCalledWith(expect.objectContaining({
      fps: 4, inference: { completedCount: 2, sampleCount: 2, meanMs: 0, medianMs: 0, p95Ms: 0 },
    }))
  })

  it('times only detectForVideo and starts with fresh statistics after restarting detection', () => {
    const s = setup()
    let now = 100
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    s.detectForVideo.mockImplementation(() => {
      now += 7
      return poseResult()
    })
    const source = {
      ...s.source,
      onLandmarks: () => { now += 30 },
      onPose: () => { now += 50 },
    }
    s.detection.start(source)
    expect(s.onDiagnostics).toHaveBeenLastCalledWith(expect.not.objectContaining({ inference: expect.anything() }))
    s.frame(1)
    now = 700
    s.frame(2)
    expect(s.onDiagnostics).toHaveBeenLastCalledWith(expect.objectContaining({
      inference: { completedCount: 2, sampleCount: 2, meanMs: 7, medianMs: 7, p95Ms: 7 },
    }))
    s.detection.stop()
    s.detection.start(source)
    s.frame(1)
    expect(s.onDiagnostics).toHaveBeenLastCalledWith(expect.objectContaining({
      inference: { completedCount: 1, sampleCount: 1, meanMs: 7, medianMs: 7, p95Ms: 7 },
    }))
  })

  it('skips unchanged media time with the animation frame fallback', () => {
    const s = setup()
    s.source.video.requestVideoFrameCallback = undefined!
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => s.enqueue(callback))
    vi.stubGlobal('cancelAnimationFrame', s.cancel)
    s.detection.start(s.source)
    s.frame(1)
    s.frame(2)
    s.video.currentTime = 0.05
    s.frame(3)
    expect(s.detectForVideo).toHaveBeenCalledTimes(2)
    s.detection.stop()
    expect(s.cancel).toHaveBeenCalledTimes(1)
  })

  it('keeps integer millisecond timestamps increasing across camera restarts', () => {
    const s = setup()
    vi.spyOn(performance, 'now').mockReturnValue(100.2)
    s.detection.start(s.source)
    s.frame(1)
    s.frame(2)
    s.detection.stop()
    s.detection.start(s.source)
    s.frame(1)
    expect(s.detectForVideo.mock.calls.map(([, timestamp]) => timestamp)).toEqual([100, 101, 102])
  })

  it('clears data and stops scheduling when the stream becomes inactive', () => {
    const s = setup()
    s.detection.start(s.source)
    s.frame(1)
    s.camera.active = false
    s.frame(2)
    expect(s.detectForVideo).toHaveBeenCalledTimes(1)
    expect(s.callbacks.size).toBe(0)
    expect(s.detection.getLatestPose()).toBeUndefined()
    expect(s.onDiagnostics).toHaveBeenLastCalledWith(idlePoseDiagnostics)
  })

  it('cancels pending frames and rejects stale callbacks through cleanup and replay', () => {
    const s = setup()
    s.detection.start(s.source)
    s.detection.start(s.source)
    expect(s.callbacks.size).toBe(1)
    const staleCallback = s.callbacks.values().next().value!
    s.detection.stop()
    expect(s.callbacks.size).toBe(0)
    expect(s.cancel).toHaveBeenCalledTimes(1)
    s.detection.start(s.source)
    staleCallback(1)
    expect(s.callbacks.size).toBe(1)
    expect(s.detectForVideo).not.toHaveBeenCalled()
    s.frame(1)
    s.detection.stop()
    expect(s.detection.getLatestPose()).toBeUndefined()
    expect(s.callbacks.size).toBe(0)
  })

  it('reports an inference failure once and clears the previous pose', () => {
    const s = setup()
    s.detectForVideo.mockReturnValueOnce(poseResult()).mockImplementationOnce(() => {
      throw new Error('Inference failed')
    })
    s.detection.start(s.source)
    s.frame(1)
    const failedCallback = s.takeFrame()
    failedCallback(2)
    failedCallback(3)
    expect(s.detectForVideo).toHaveBeenCalledTimes(2)
    expect(s.callbacks.size).toBe(0)
    expect(s.detection.getLatestPose()).toBeUndefined()
    expect(s.onDiagnostics).toHaveBeenLastCalledWith({ ...idlePoseDiagnostics, status: 'failed' })
    expect(s.onDiagnostics.mock.calls.filter(([value]) => value.status === 'failed')).toHaveLength(1)
  })

  it('prevents further inference as soon as a real session lease is released', async () => {
    const s = setup()
    const close = vi.fn()
    const model = { ...s.model, close } as unknown as PoseLandmarker
    vi.mocked(FilesetResolver.forVisionTasks).mockResolvedValue({ wasmLoaderPath: 'loader', wasmBinaryPath: 'binary' })
    vi.mocked(PoseLandmarker.createFromOptions).mockResolvedValue(model)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1]))))
    const session = createPoseLandmarkerSession()
    const lease = session.acquire()
    expect(lease.getLandmarker()).toBeUndefined()
    await lease.ready
    expect(lease.getLandmarker()).toBe(model)
    s.detection.start({ ...s.source, getLandmarker: lease.getLandmarker })
    s.frame(1)
    lease.release()
    expect(lease.getLandmarker()).toBeUndefined()
    expect(close).not.toHaveBeenCalled()
    s.frame(2)
    expect(s.detectForVideo).toHaveBeenCalledTimes(1)
    expect(s.callbacks.size).toBe(0)
    expect(s.onDiagnostics).toHaveBeenLastCalledWith(idlePoseDiagnostics)
    await Promise.resolve()
    expect(close).toHaveBeenCalledTimes(1)
  })
})
