import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const mocks = vi.hoisted(() => ({
  acquire: vi.fn(),
  renderSkeleton: vi.fn(),
  useEffect: vi.fn(),
  useRef: vi.fn(),
  useState: vi.fn(),
}))

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useEffect: mocks.useEffect,
  useRef: mocks.useRef,
  useState: mocks.useState,
}))

vi.mock('./poseLandmarker', () => ({
  defaultPoseModel: 'full',
  poseModels: { full: { label: 'Full' }, lite: { label: 'Lite' } },
  createPoseLandmarkerSession: () => ({ acquire: mocks.acquire }),
}))

vi.mock('./skeletonRenderer', () => ({
  createSkeletonRenderer: () => ({ render: mocks.renderSkeleton, dispose: vi.fn() }),
}))

type View = ReactElement<{
  children?: unknown
  ref?: { current: unknown }
  disabled?: boolean
  onClick?: () => void | Promise<void>
  onChange?: (event: { target: { value: string } }) => void
}>

function isElement(value: unknown): value is View {
  return !!value && typeof value === 'object' && 'props' in value
}

function elements(value: unknown): View[] {
  if (Array.isArray(value)) return value.flatMap(elements)
  return isElement(value) ? [value, ...elements(value.props.children)] : []
}

function content(value: unknown): string {
  if (Array.isArray(value)) return value.map(content).join('')
  if (isElement(value)) return content(value.props.children)
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

class Track extends EventTarget {
  readyState: MediaStreamTrackState = 'live'
  addEventListener = vi.fn(super.addEventListener.bind(this))
  removeEventListener = vi.fn(super.removeEventListener.bind(this))
  stop = vi.fn(() => { this.readyState = 'ended' })

  disconnect() {
    this.readyState = 'ended'
    this.dispatchEvent(new Event('ended'))
  }
}

function camera(...tracks: Track[]) {
  return {
    getVideoTracks: () => tracks,
    getTracks: () => tracks,
  }
}

// Run App's handlers and effect cleanup in Vitest's Node environment.
// The video and canvas refs stand in for the host elements.
function mountApp() {
  let frame: VideoFrameRequestCallback | undefined
  const video = Object.assign(new EventTarget(), {
    srcObject: null as unknown,
    readyState: 2,
    videoWidth: 640,
    videoHeight: 480,
    requestVideoFrameCallback: (callback: VideoFrameRequestCallback) => {
      frame = callback
      return 1
    },
    cancelVideoFrameCallback: vi.fn(() => { frame = undefined }),
  })
  const state: { value: unknown; set: (value: unknown) => void }[] = []
  const refs: { current: unknown }[] = []
  const effects: { deps: unknown[]; cleanup?: () => void }[] = []
  let stateIndex = 0
  let refIndex = 0
  let effectIndex = 0
  let cleanups: (() => void)[] = []
  let setups: (() => void)[] = []
  mocks.useState.mockImplementation((initial: unknown) => {
    const index = stateIndex++
    const slot = state[index] ??= {
      value: typeof initial === 'function' ? initial() : initial,
      set: (value) => { state[index].value = value },
    }
    return [slot.value, slot.set]
  })
  mocks.useRef.mockImplementation((current: unknown) => refs[refIndex++] ??= { current })
  mocks.useEffect.mockImplementation((setup: () => (() => void) | undefined, deps: unknown[]) => {
    const index = effectIndex++
    const previous = effects[index]
    if (previous && deps.every((dep, i) => Object.is(dep, previous.deps[i]))) return
    if (previous?.cleanup) cleanups.push(previous.cleanup)
    effects[index] = { deps }
    setups.push(() => { effects[index].cleanup = setup() })
  })
  let view: View
  function render() {
    stateIndex = refIndex = effectIndex = 0
    cleanups = []
    setups = []
    view = App()
    find('video').props.ref!.current = video
    find('canvas').props.ref!.current = canvas
    cleanups.forEach((cleanup) => cleanup())
    setups.forEach((setup) => setup())
    return content(view)
  }
  const canvas = {}
  function find(type: string, label?: string) {
    return elements(view).find((element) => element.type === type && (
      label === undefined || content(element) === label
    ))!
  }
  render()
  return {
    find, render, video,
    tick(presentedFrames: number) {
      const callback = frame
      if (!callback) throw new Error('No inference frame scheduled')
      frame = undefined
      callback(0, { presentedFrames } as VideoFrameCallbackMetadata)
    },
    unmount() {
      effects.forEach(({ cleanup }) => cleanup?.())
      effects.length = 0
    },
  }
}

describe('App camera lifecycle', () => {
  const getUserMedia = vi.fn()
  const landmarks = Array.from({ length: 33 }, (_, index) => ({
    x: 0.1 + index / 50,
    y: 0.1 + (index % 5) / 10,
    z: 0,
    visibility: 1,
  }))
  let now: number
  const detectForVideo = vi.fn(() => {
    now += 5
    return { landmarks: [landmarks], worldLandmarks: [] }
  })
  let app: ReturnType<typeof mountApp>

  beforeEach(async () => {
    vi.resetAllMocks()
    now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    mocks.acquire.mockImplementation(() => ({
      ready: Promise.resolve('GPU'),
      getLandmarker: () => ({ detectForVideo }),
      release: vi.fn(),
    }))
    app = mountApp()
    await Promise.resolve()
    app.render()
  })

  afterEach(() => {
    app.unmount()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  async function start(stream: ReturnType<typeof camera>) {
    const button = app.find('button', 'Start Camera')
    expect(button.props.disabled).toBe(false)
    getUserMedia.mockResolvedValueOnce(stream)
    await button.props.onClick!()
    expect(app.render()).toContain('Camera is live.')
    expect(app.video.srcObject).toBe(stream)
  }

  it('clears active detection and measurements when the last video track ends, then restarts', async () => {
    const first = new Track()
    const last = new Track()
    await start(camera(first, last))
    app.tick(1)
    now = 600
    app.tick(2)
    expect(app.render()).toContain('Detection FPS3.3')
    expect(app.render()).toContain('Mean latency5.00 ms')
    expect(app.render()).toContain('Minimum landmark visibility 1.00')
    expect(app.render()).toContain('°')
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(landmarks)

    first.disconnect()
    expect(app.render()).toContain('Camera is live.')
    expect(app.video.cancelVideoFrameCallback).not.toHaveBeenCalled()
    last.disconnect()
    const disconnected = app.render()
    expect(disconnected).toContain('Camera is off.')
    expect(disconnected).toContain('The camera disconnected.')
    expect(disconnected).toContain('Landmarks: 0')
    for (const label of ['Completed calls', 'Detection FPS', 'Latency samples', 'Mean latency', 'Median latency', 'P95 latency']) {
      expect(disconnected).toContain(`${label}—`)
    }
    expect(disconnected).not.toContain('Minimum landmark visibility')
    expect(disconnected).not.toContain('°')
    expect(app.video.srcObject).toBeNull()
    expect(app.video.cancelVideoFrameCallback).toHaveBeenCalledOnce()
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(undefined)
    for (const track of [first, last]) {
      expect(track.stop).toHaveBeenCalledOnce()
      expect(track.removeEventListener).toHaveBeenCalledWith('ended', track.addEventListener.mock.calls[0][1])
    }

    await start(camera(new Track()))
    app.tick(1)
    expect(app.render()).toContain('Landmarks: 33')
    expect(app.render()).not.toContain('The camera disconnected.')
    expect(mocks.acquire).toHaveBeenCalledTimes(1)
  })

  it('handles a disconnect while the replacement model is loading', async () => {
    const track = new Track()
    await start(camera(track))
    let finishLoading!: (delegate: 'CPU') => void
    const ready = new Promise<'CPU'>((resolve) => { finishLoading = resolve })
    mocks.acquire.mockReturnValueOnce({
      ready,
      getLandmarker: () => ({ detectForVideo }),
      release: vi.fn(),
    })
    app.find('select').props.onChange!({ target: { value: 'lite' } })
    expect(app.render()).toContain('Loading model')
    expect(mocks.acquire).toHaveBeenLastCalledWith('lite')
    expect(track.addEventListener).toHaveBeenCalledOnce()
    expect(track.removeEventListener).not.toHaveBeenCalled()

    track.disconnect()
    expect(app.render()).toContain('The camera disconnected.')
    expect(app.video.srcObject).toBeNull()
    finishLoading('CPU')
    await ready
    expect(app.render()).toContain('Model ready (CPU)')
    expect(app.find('button', 'Start Camera').props.disabled).toBe(false)
    expect(detectForVideo).not.toHaveBeenCalled()
  })

  it('removes listeners on manual stop and unmount and ignores old callbacks', async () => {
    const oldTrack = new Track()
    await start(camera(oldTrack))
    const [, staleListener] = oldTrack.addEventListener.mock.calls[0]
    app.find('button', 'Stop Camera').props.onClick!()
    expect(app.render()).toContain('Camera is off.')
    expect(oldTrack.removeEventListener).toHaveBeenCalledWith('ended', staleListener)
    expect(oldTrack.stop).toHaveBeenCalledOnce()

    const currentTrack = new Track()
    const currentStream = camera(currentTrack)
    await start(currentStream)
    if (typeof staleListener !== 'function') throw new Error('Expected a track callback')
    staleListener.call(oldTrack, new Event('ended'))
    expect(app.render()).toContain('Camera is live.')
    expect(app.render()).not.toContain('The camera disconnected.')
    expect(app.video.srcObject).toBe(currentStream)
    expect(currentTrack.stop).not.toHaveBeenCalled()

    app.unmount()
    expect(currentTrack.removeEventListener).toHaveBeenCalledWith('ended', currentTrack.addEventListener.mock.calls[0][1])
    expect(currentTrack.stop).toHaveBeenCalledOnce()
    expect(app.video.srcObject).toBeNull()
  })
})
