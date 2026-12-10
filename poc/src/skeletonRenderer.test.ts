import { PoseLandmarker } from '@mediapipe/tasks-vision'
import type { NormalizedLandmark, PoseLandmarkerResult } from '@mediapipe/tasks-vision'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPoseDetection } from './poseDetection'
import { createSkeletonRenderer } from './skeletonRenderer'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const context = {
    setTransform: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
    beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(),
  }
  const canvas = {
    width: 300, height: 150, hidden: false,
    getContext: vi.fn(() => context),
    getBoundingClientRect: () => size,
  }
  const size = { width: 320, height: 180 }
  const video = Object.assign(new EventTarget(), { videoWidth: 640, videoHeight: 480 })
  const queries: EventTarget[] = []
  const browser = Object.assign(new EventTarget(), {
    devicePixelRatio: 1,
    matchMedia: vi.fn(() => {
      const query = new EventTarget()
      queries.push(query)
      return query
    }),
  })
  const observe = vi.fn()
  const disconnect = vi.fn()
  let resize = () => {}
  vi.stubGlobal('window', browser)
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = vi.fn(callback) }
    observe = observe
    disconnect = disconnect
  })

  return {
    context, canvas, video, size, browser, queries, observe, disconnect,
    resize: () => resize(),
    create: (options?: Parameters<typeof createSkeletonRenderer>[2]) => createSkeletonRenderer(
      canvas as unknown as HTMLCanvasElement,
      video as unknown as HTMLVideoElement,
      options,
    ),
  }
}

function landmark(x: number, y: number, visibility = 1): NormalizedLandmark {
  return { x, y, z: 0, visibility }
}

function headAndShoulders(visibility = 1): (NormalizedLandmark | undefined)[] {
  const points = Array<NormalizedLandmark | undefined>(33).fill(undefined)
  points[7] = landmark(0.125, 0.125, visibility)
  points[8] = landmark(0.625, 0.375, visibility)
  points[11] = landmark(0.25, 0.5, visibility)
  points[12] = landmark(0.875, 0.75, visibility)
  return points
}

describe('Skeleton renderer', () => {
  it('projects the asymmetric midpoints, preserving the official shoulder stroke and all original dots', () => {
    const s = setup()
    const renderer = s.create()
    const points = Object.freeze(headAndShoulders().map((point) => point && Object.freeze(point)))
    renderer.render(points)

    expect(s.context.rect).toHaveBeenCalledWith(40, 0, 240, 180)
    expect(s.context.clip).toHaveBeenCalledOnce()
    expect(s.context.lineTo.mock.calls).toEqual([[250, 135], [175, 112.5]])
    expect(s.context.moveTo.mock.calls.slice(0, 2)).toEqual([[100, 90], [130, 45]])
    expect(s.context.stroke).toHaveBeenCalledOnce()
    expect(s.context.arc.mock.calls.map(([x, y]) => [x, y])).toEqual([
      [70, 22.5], [190, 67.5], [100, 90], [250, 135],
    ])
    expect(points).toEqual(headAndShoulders())
    expect(s.canvas.hidden).toBe(false)
    renderer.dispose()
  })

  it('mirrors the custom segment and redraws it at the same CSS coordinates after a pixel ratio change', () => {
    const s = setup()
    const renderer = s.create({ mirrored: true })
    renderer.render(headAndShoulders())
    s.browser.devicePixelRatio = 2
    s.queries[0].dispatchEvent(new Event('change'))
    expect([s.canvas.width, s.canvas.height]).toEqual([640, 360])
    expect(s.context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
    expect(s.context.moveTo.mock.calls.filter(([x, y]) => x === 190 && y === 45)).toHaveLength(2)
    expect(s.context.lineTo.mock.calls.filter(([x, y]) => x === 145 && y === 112.5)).toHaveLength(2)
    renderer.dispose()
  })

  it.each([7, 8, 11, 12])('omits the custom segment when landmark %i is missing', (index) => {
    const s = setup()
    const renderer = s.create()
    const points = headAndShoulders()
    points[index] = undefined
    renderer.render(points)
    expect(s.context.lineTo).not.toHaveBeenCalledWith(175, 112.5)
    renderer.dispose()
  })

  it.each([
    ['non-finite x', { x: NaN }],
    ['non-finite y', { y: Infinity }],
    ['x below the image bounds', { x: -0.01 }],
    ['y above the image bounds', { y: 1.01 }],
    ['missing visibility', { visibility: undefined }],
    ['non-finite visibility', { visibility: NaN }],
    ['negative visibility', { visibility: -0.01 }],
    ['visibility above one', { visibility: 1.01 }],
    ['visibility below the threshold', { visibility: 0.49 }],
  ])('omits the custom segment for %s while keeping the official shoulder stroke', (_, invalid) => {
    const s = setup()
    const renderer = s.create()
    const points = headAndShoulders()
    // Exercise malformed runtime input despite the SDK's required fields.
    points[7] = { ...landmark(0.125, 0.125), ...invalid } as NormalizedLandmark
    renderer.render(points)
    expect(s.context.lineTo.mock.calls).toEqual([[250, 135]])
    renderer.dispose()
  })

  it('accepts visibility exactly at the configured threshold', () => {
    const s = setup()
    const renderer = s.create({ visibilityThreshold: 0.75 })
    renderer.render(headAndShoulders(0.75))
    expect(s.context.lineTo).toHaveBeenLastCalledWith(175, 112.5)
    s.context.lineTo.mockClear()
    const belowThreshold = headAndShoulders()
    belowThreshold[7] = landmark(0.125, 0.125, 0.74)
    renderer.render(belowThreshold)
    expect(s.context.lineTo.mock.calls).toEqual([[250, 135]])
    renderer.dispose()
  })

  it('omits the custom segment when the derived centers coincide', () => {
    const s = setup()
    const renderer = s.create()
    const points = headAndShoulders()
    points[11] = landmark(0.25, 0.25)
    points[12] = landmark(0.5, 0.25)
    renderer.render(points)
    expect(s.context.lineTo.mock.calls).toEqual([[160, 45]])
    renderer.dispose()
  })

  it('clears the custom line on an invalid frame and clears the overlay on an empty pose', () => {
    const s = setup()
    const renderer = s.create()
    renderer.render(headAndShoulders())
    expect(s.context.lineTo).toHaveBeenLastCalledWith(175, 112.5)
    s.context.lineTo.mockClear()
    s.context.clearRect.mockClear()

    const invalid = headAndShoulders()
    invalid[8] = undefined
    renderer.render(invalid)
    s.resize()
    expect(s.context.clearRect).toHaveBeenCalledTimes(2)
    expect(s.context.lineTo.mock.calls).toEqual([[250, 135], [250, 135]])

    s.context.lineTo.mockClear()
    s.context.arc.mockClear()
    s.context.clearRect.mockClear()
    renderer.render([])
    s.resize()
    expect(s.context.clearRect).toHaveBeenCalledTimes(2)
    expect(s.context.lineTo).not.toHaveBeenCalled()
    expect(s.context.arc).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it('uses official connections and maps normalized points into the centered video rectangle', () => {
    const s = setup()
    const renderer = s.create()
    const { start, end } = PoseLandmarker.POSE_CONNECTIONS[0]
    const points: NormalizedLandmark[] = []
    points[start] = Object.freeze(landmark(0.25, 0.25))
    points[end] = Object.freeze(landmark(0.75, 0.75))
    renderer.render(Object.freeze(points))

    expect(s.context.rect).toHaveBeenCalledWith(40, 0, 240, 180)
    expect(s.context.clip).toHaveBeenCalledOnce()
    expect(s.context.moveTo).toHaveBeenCalledWith(100, 45)
    expect(s.context.lineTo).toHaveBeenCalledExactlyOnceWith(220, 135)
    expect(s.context.arc.mock.calls.map(([x, y]) => [x, y])).toEqual(
      expect.arrayContaining([[100, 45], [220, 135]]),
    )
    renderer.dispose()
  })

  it('maps a wide video within a tall viewport and redraws on resize with optional mirroring', () => {
    const s = setup()
    const renderer = s.create({ mirrored: true })
    s.video.videoWidth = 1920
    s.video.videoHeight = 1080
    s.size.width = 160
    s.size.height = 320
    renderer.render([landmark(0.25, 0.2)])
    expect(s.context.rect).toHaveBeenLastCalledWith(0, 115, 160, 90)
    expect(s.context.arc).toHaveBeenLastCalledWith(120, 133, 3, 0, 2 * Math.PI)

    s.size.width = 320
    s.resize()
    expect(s.context.rect).toHaveBeenLastCalledWith(0, 70, 320, 180)
    expect(s.context.arc).toHaveBeenLastCalledWith(240, 106, 3, 0, 2 * Math.PI)
    renderer.dispose()
  })

  it('resizes the backing store on device pixel ratio changes without stacking transforms', () => {
    const s = setup()
    const renderer = s.create()
    renderer.render([landmark(0.5, 0.5)])
    s.browser.devicePixelRatio = 2
    s.queries[0].dispatchEvent(new Event('change'))
    expect([s.canvas.width, s.canvas.height]).toEqual([640, 360])
    expect(s.browser.matchMedia).toHaveBeenLastCalledWith('(resolution: 2dppx)')
    s.resize()
    expect(s.context.setTransform.mock.calls.slice(-2)).toEqual([
      [1, 0, 0, 1, 0, 0],
      [2, 0, 0, 2, 0, 0],
    ])
    expect(s.context.clearRect).toHaveBeenLastCalledWith(0, 0, 640, 360)
    renderer.dispose()
  })

  it('filters by the provisional visualization threshold without renumbering or mutating landmarks', () => {
    const s = setup()
    const renderer = s.create()
    const { start, end } = PoseLandmarker.POSE_CONNECTIONS[0]
    const points: (NormalizedLandmark | undefined)[] = []
    points[start] = Object.freeze(landmark(0.25, 0.25, 0.5))
    points[end] = Object.freeze(landmark(0.75, 0.75, 0.49))
    points[33] = landmark(NaN, 0.4)
    points[34] = landmark(0.2, Infinity)
    points[35] = landmark(0.2, 0.4, NaN)
    points[36] = { x: 0.2, y: 0.4, z: 0 } as NormalizedLandmark
    points[37] = { y: 0.4, z: 0, visibility: 1 } as NormalizedLandmark
    points[38] = landmark(0.2, 0.4, Infinity)
    renderer.render(Object.freeze(points))
    expect(s.context.arc).toHaveBeenCalledExactlyOnceWith(100, 45, 3, 0, 2 * Math.PI)
    expect(s.context.lineTo).not.toHaveBeenCalled()
    expect(points[end]?.visibility).toBe(0.49)
    renderer.dispose()

    const customRenderer = s.create({ visibilityThreshold: 0.4 })
    customRenderer.render(points)
    expect(s.context.lineTo).toHaveBeenCalledExactlyOnceWith(220, 135)
    customRenderer.dispose()
  })

  it('clears old pixels for empty poses, unavailable video, and zero-sized canvas', () => {
    const s = setup()
    const renderer = s.create()
    const points = [landmark(0.5, 0.5)]
    renderer.render(points)
    s.context.arc.mockClear()
    renderer.render([])
    s.resize()
    expect(s.context.clearRect).toHaveBeenLastCalledWith(0, 0, 320, 180)
    expect(s.context.arc).not.toHaveBeenCalled()

    s.video.videoWidth = 0
    renderer.render(points)
    expect(s.context.arc).not.toHaveBeenCalled()
    s.video.dispatchEvent(new Event('emptied'))
    s.video.videoWidth = 640
    s.resize()
    expect(s.context.arc).not.toHaveBeenCalled()

    s.size.width = 0
    renderer.render(points)
    expect(s.canvas.width).toBe(0)
    expect(s.context.arc).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it('clears and removes all resize and video listeners on disposal', () => {
    const s = setup()
    const renderer = s.create()
    const points = [landmark(0.5, 0.5)]
    renderer.render(points)
    renderer.dispose()
    expect(s.disconnect).toHaveBeenCalledOnce()
    expect(s.context.clearRect).toHaveBeenLastCalledWith(0, 0, 320, 180)
    s.context.clearRect.mockClear()
    s.browser.dispatchEvent(new Event('resize'))
    s.video.dispatchEvent(new Event('resize'))
    s.video.dispatchEvent(new Event('emptied'))
    s.queries[0].dispatchEvent(new Event('change'))
    s.resize()
    renderer.render(points)
    expect(s.context.clearRect).not.toHaveBeenCalled()
    expect(s.browser.matchMedia).toHaveBeenCalledOnce()
  })

  it('contains drawing failures, hides partial pixels and still cleans up', () => {
    const s = setup()
    const renderer = s.create()
    s.context.arc.mockImplementation(() => { throw new Error('Canvas drawing failed') })
    renderer.render([landmark(0.5, 0.5)])
    expect(s.context.restore).toHaveBeenCalledOnce()
    expect(s.canvas.hidden).toBe(true)
    s.resize()
    renderer.render([landmark(0.4, 0.2)])
    expect(s.context.arc).toHaveBeenCalledOnce()
    renderer.dispose()
    expect(s.disconnect).toHaveBeenCalledOnce()
  })

  it('draws existing detection results and cannot redraw a stale pose after the loop stops', () => {
    const s = setup()
    const renderer = s.create()
    const detection = createPoseDetection()
    let frame!: VideoFrameRequestCallback
    const video = Object.assign(s.video, {
      readyState: 2,
      requestVideoFrameCallback: (callback: VideoFrameRequestCallback) => {
        frame = callback
        return 1
      },
      cancelVideoFrameCallback: vi.fn(),
    })
    const points = headAndShoulders().map((point) => point ?? landmark(0.5, 0.5, 0))
    const result: PoseLandmarkerResult = { landmarks: [points], worldLandmarks: [], close: vi.fn() }
    const model = { detectForVideo: vi.fn(() => result) }
    detection.start({
      video: video as unknown as HTMLVideoElement,
      getLandmarker: () => model,
      isCameraActive: () => true,
      onDiagnostics: vi.fn(),
      onLandmarks: renderer.render,
    })
    frame(0, { presentedFrames: 1 } as VideoFrameCallbackMetadata)
    expect(model.detectForVideo).toHaveBeenCalledOnce()
    expect(s.context.arc).toHaveBeenCalledTimes(4)
    expect(s.context.lineTo).toHaveBeenLastCalledWith(175, 112.5)
    s.context.lineTo.mockClear()
    detection.stop()
    frame(0, { presentedFrames: 2 } as VideoFrameCallbackMetadata)
    s.resize()
    expect(model.detectForVideo).toHaveBeenCalledOnce()
    expect(s.context.arc).toHaveBeenCalledTimes(4)
    expect(s.context.lineTo).not.toHaveBeenCalled()
    expect(s.context.clearRect).toHaveBeenLastCalledWith(0, 0, 320, 180)
    renderer.dispose()
  })
})
