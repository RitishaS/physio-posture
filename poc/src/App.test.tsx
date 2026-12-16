import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { measureJointAngles } from '../../shared/pose/jointMeasurements'

const mocks = vi.hoisted(() => ({
  acquire: vi.fn(),
  renderSkeleton: vi.fn(),
  clearAngles: vi.fn(),
  setReferenceLinesVisible: vi.fn(),
  setDeviationLinesVisible: vi.fn(),
  setVisualization: vi.fn(),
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

vi.mock('../../shared/pose/poseLandmarker', () => ({
  defaultPoseModel: 'full',
  poseModels: { full: { label: 'Full' }, lite: { label: 'Lite' } },
  createPoseLandmarkerSession: () => ({ acquire: mocks.acquire }),
}))

vi.mock('../../shared/pose/skeletonRenderer', () => ({
  createSkeletonRenderer: () => ({
    render: mocks.renderSkeleton,
    clearAngles: mocks.clearAngles,
    setReferenceLinesVisible: mocks.setReferenceLinesVisible,
    setDeviationLinesVisible: mocks.setDeviationLinesVisible,
    setVisualization: mocks.setVisualization,
    dispose: vi.fn(),
  }),
}))

type View = ReactElement<{
  children?: unknown
  id?: string
  name?: string
  value?: string
  ref?: { current: unknown }
  disabled?: boolean
  checked?: boolean
  onClick?: () => void | Promise<void>
  onChange?: (event: { target: { value: string; checked?: boolean } }) => void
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
  muted = false
  setMuted(value: boolean) {
    this.muted = value
    this.dispatchEvent(new Event(value ? 'mute' : 'unmute'))
  }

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
      set: (value) => { state[index].value = typeof value === 'function' ? value(state[index].value) : value },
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
      label === undefined || content(element) === label || element.props.name === label || element.props.id === label
    ))!
  }
  render()
  return {
    find, render, video,
    pendingFrame: () => frame!,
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
  const detectForVideo = vi.fn((): { landmarks: typeof landmarks[]; worldLandmarks: typeof landmarks[] } => {
    now += 5
    return { landmarks: [landmarks], worldLandmarks: [] }
  })
  let app: ReturnType<typeof mountApp>

  function click(label: string) {
    const button = app.find('button', label)
    expect(button.props.disabled).toBe(false)
    return button.props.onClick!()
  }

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
    getUserMedia.mockResolvedValueOnce(stream)
    await click('Start Camera')
    expect(app.render()).toContain('Camera is live.')
    expect(app.video.srcObject).toBe(stream)
  }

  function toggleReferenceLines(checked: boolean) {
    app.find('input', 'referenceLines').props.onChange!({ target: { value: 'on', checked } })
  }

  function toggleDeviationLines(checked: boolean) {
    app.find('input', 'deviationLines').props.onChange!({ target: { value: 'on', checked } })
  }

  function selectVisualization(control: 'visualizationMode' | 'visualizationView', value: string) {
    app.find('select', control).props.onChange!({ target: { value } })
    return app.render()
  }

  it('keeps the preview summary independent of trial metadata', () => {
    const summary = () => content(app.find('div', 'active-visualization'))
    expect(summary()).toBe('General MovementAll views')
    expect(app.render()).toContain('Trial metadata does not change the live skeleton.')
    selectVisualization('visualizationMode', 'standing')
    expect(summary()).toBe('Standing PostureView required')
    selectVisualization('visualizationView', 'rear')
    fillTrialMetadata()
    expect(summary()).toBe('Standing PostureBack')
    expect(mocks.setVisualization).toHaveBeenCalledTimes(2)
  })

  it('requires a fresh manual selection for each posture mode and hides the entire angle panel in static modes', async () => {
    expect(app.find('select', 'visualizationMode').props.value).toBe('general')
    expect(app.find('select', 'visualizationView')).toBeUndefined()
    await start(camera(new Track()))
    app.tick(1)
    expect(app.render()).toContain('Left shoulder')

    const waiting = selectVisualization('visualizationMode', 'standing')
    expect(waiting).toContain('Select a visualization camera view to enable reference and deviation lines.')
    expect(waiting).not.toContain('Geometric included angles')
    expect(waiting).not.toContain('Left knee')
    expect(app.find('select', 'visualizationView').props.value).toBe('')
    expect(mocks.setVisualization).toHaveBeenLastCalledWith('standing', '')

    const side = selectVisualization('visualizationView', 'left_side')
    expect(side).not.toContain('Left knee')
    expect(side).not.toContain('Right knee')
    expect(app.find('select', 'measurementMethod')).toBeUndefined()
    expect(mocks.setVisualization).toHaveBeenLastCalledWith('standing', 'left_side')
    expect(detectForVideo).toHaveBeenCalledOnce()

    const invalid = landmarks.map((point, index) => index === 25 ? { ...point, visibility: 0.5 } : point)
    detectForVideo.mockReturnValueOnce({ landmarks: [invalid], worldLandmarks: [] })
    app.tick(2)
    expect(app.render()).not.toContain('Required landmark below the visibility threshold')
    expect(selectVisualization('visualizationMode', 'sitting')).not.toContain('Left knee')
    expect(app.find('select', 'visualizationView').props.value).toBe('')
    expect(selectVisualization('visualizationView', 'right_side')).not.toContain('Right knee')
    expect(selectVisualization('visualizationMode', 'general')).toContain('Left shoulder')
    expect(app.find('select', 'visualizationView')).toBeUndefined()
    expect(detectForVideo).toHaveBeenCalledTimes(2)
  })

  it('defaults deviation lines to off and toggles them during World joint measurement without another inference', async () => {
    expect(app.find('input', 'deviationLines').props.checked).toBe(false)
    expect(content(app.find('p', 'deviation-lines-description'))).toContain('Experimental 2D image-plane angles')
    await start(camera(new Track()))
    app.find('select', 'measurementMethod').props.onChange!({ target: { value: 'world' } })
    app.tick(1)
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(landmarks, expect.any(Array), 'world')
    expect(mocks.setDeviationLinesVisible).not.toHaveBeenCalled()
    toggleDeviationLines(true)
    app.render()
    expect(app.find('input', 'deviationLines').props.checked).toBe(true)
    toggleDeviationLines(false)
    app.render()
    expect(app.find('input', 'deviationLines').props.checked).toBe(false)
    expect(mocks.setDeviationLinesVisible.mock.calls).toEqual([[true], [false]])
    expect(detectForVideo).toHaveBeenCalledOnce()
  })

  it('starts with reference lines off and toggles the renderer without requesting another inference', async () => {
    expect(app.find('input', 'referenceLines').props.checked).toBe(false)
    expect(content(app.find('p', 'reference-lines-description'))).toContain('Experimental image-axis guides')
    await start(camera(new Track()))
    app.tick(1)
    expect(mocks.setReferenceLinesVisible).not.toHaveBeenCalled()
    toggleReferenceLines(true)
    expect(mocks.setReferenceLinesVisible).toHaveBeenLastCalledWith(true)
    app.render()
    expect(app.find('input', 'referenceLines').props.checked).toBe(true)
    toggleReferenceLines(false)
    expect(mocks.setReferenceLinesVisible).toHaveBeenLastCalledWith(false)
    expect(detectForVideo).toHaveBeenCalledOnce()
    expect(mocks.renderSkeleton).toHaveBeenCalledOnce()
  })

  it.each(['pose loss', 'camera stop', 'disconnect', 'model switch'])(
    'clears the renderer before reference and deviation toggles after %s',
    async (event) => {
      const track = new Track()
      await start(camera(track))
      toggleReferenceLines(true)
      toggleDeviationLines(true)
      app.tick(1)
      expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(landmarks, expect.any(Array), 'image')

      switch (event) {
        case 'pose loss':
          detectForVideo.mockReturnValueOnce({ landmarks: [], worldLandmarks: [] })
          app.tick(2)
          break
        case 'camera stop': click('Stop Camera'); break
        case 'disconnect': track.disconnect(); break
        case 'model switch': app.find('select', 'poseModel').props.onChange!({ target: { value: 'lite' } }); break
      }
      expect(mocks.renderSkeleton).toHaveBeenLastCalledWith()
      toggleReferenceLines(false)
      toggleReferenceLines(true)
      toggleDeviationLines(false)
      toggleDeviationLines(true)
      expect(mocks.renderSkeleton).toHaveBeenLastCalledWith()
      expect(detectForVideo).toHaveBeenCalledTimes(event === 'pose loss' ? 2 : 1)
    },
  )

  function fillTrialMetadata(trialId = 'T001', volunteerCode = 'V001') {
    for (const [type, name, value] of [
      ['input', 'trialId', trialId], ['input', 'volunteerCode', volunteerCode], ['select', 'testId', 'B01'],
      ['select', 'movementCase', 'neutral_standing'], ['select', 'cameraView', 'front'],
    ]) {
      app.find(type, name).props.onChange!({ target: { value } })
      app.render()
    }
  }

  function startRecording() {
    fillTrialMetadata()
    click('Start Recording')
    expect(app.render()).toContain('Completed inferences0')
    expect(app.find('button', 'Stop Recording').props.disabled).toBe(false)
  }

  function expectRecordingBlocked(reason: string) {
    app.render()
    expect(content(app.find('p', 'trial-recording-status'))).toBe(reason)
    expect(app.find('button', 'Start Recording').props.disabled).toBe(true)
  }

  it('explains an inactive camera and enables recording once Full is ready on GPU with a live track', async () => {
    fillTrialMetadata()
    expectRecordingBlocked('Camera is off.')
    await start(camera(new Track()))
    expect(app.render()).toContain('Model ready (GPU) · Full')
    expect(app.render()).toContain('Ready to record')
    click('Start Recording')
    expect(app.render()).toContain('Recording is already in progress.')
  })

  it('explains model loading and enables recording when Lite finishes loading on CPU', async () => {
    await start(camera(new Track()))
    fillTrialMetadata()
    let finishLoading!: (delegate: 'CPU') => void
    const ready = new Promise<'CPU'>((resolve) => { finishLoading = resolve })
    mocks.acquire.mockReturnValueOnce({
      ready,
      getLandmarker: () => ({ detectForVideo }),
      release: vi.fn(),
    })
    app.find('select', 'poseModel').props.onChange!({ target: { value: 'lite' } })
    expectRecordingBlocked('Pose model: Loading model.')
    expect(mocks.acquire).toHaveBeenLastCalledWith('lite')
    finishLoading('CPU')
    await ready
    expect(app.render()).toContain('Model ready (CPU) · Lite')
    expect(app.render()).toContain('Ready to record')
    click('Start Recording')
  })

  it('recomputes metadata blockers as invalid IDs and missing selections are corrected', async () => {
    await start(camera(new Track()))
    fillTrialMetadata('T01', 'V01')
    expect(app.render()).toContain('T followed by 3 to 10 digits, for example T001.')
    expect(app.render()).toContain('V followed by 3 to 10 digits, for example V001.')
    expectRecordingBlocked('Use T followed by 3 to 10 digits for the trial ID.')
    app.find('input', 'trialId').props.onChange!({ target: { value: 't001' } })
    expectRecordingBlocked('Use V followed by 3 to 10 digits for the volunteer code.')
    expect(app.render()).not.toContain('Use T followed by 3 to 10 digits for the trial ID.')
    app.find('input', 'volunteerCode').props.onChange!({ target: { value: 'v001' } })
    app.find('select', 'cameraView').props.onChange!({ target: { value: '' } })
    expectRecordingBlocked('Select a camera view.')
    app.find('select', 'cameraView').props.onChange!({ target: { value: 'front' } })
    expect(app.render()).toContain('Ready to record')
    expect(app.render()).not.toContain('Select a camera view.')
    click('Start Recording')
  })

  it.each([
    ['manual', 'Manual stop'],
    ['camera', 'Camera stopped'],
    ['disconnect', 'Camera disconnected'],
    ['model', 'Configuration changed'],
    ['method', 'Configuration changed'],
    ['failure', 'Inference failed'],
  ])('retains exportable rows after %s interruption', async (action, label) => {
    const track = new Track()
    await start(camera(track))
    startRecording()
    app.tick(1)
    expect(app.render()).toContain('Completed inferences1')
    expect(app.find('button', 'Export CSV').props.disabled).toBe(true)
    switch (action) {
      case 'manual': click('Stop Recording'); break
      case 'camera': click('Stop Camera'); break
      case 'disconnect': track.disconnect(); break
      case 'model': app.find('select', 'poseModel').props.onChange!({ target: { value: 'lite' } }); break
      case 'method': app.find('select', 'measurementMethod').props.onChange!({ target: { value: 'world' } }); break
      case 'failure':
        detectForVideo.mockImplementationOnce(() => { throw new Error('inference failed') })
        app.tick(2)
        break
    }
    expect(app.render()).toContain(label)
    expect(app.render()).toContain('Recorded rows8')
    expect(app.find('button', 'Export CSV').props.disabled).toBe(false)
    expect(app.find('button', 'Start Recording').props.disabled).toBe(true)
    click('Clear Trial')
    expect(app.render()).toContain('Recorded rows0')
    expect(app.find('button', 'Export CSV').props.disabled).toBe(true)
  })

  it('exports fresh sampled angles while the UI retains its previous angles', async () => {
    await start(camera(new Track()))
    startRecording()
    app.tick(1)
    const first = measureJointAngles({ landmarks, worldLandmarks: undefined }, 'image', 640, 480)[0]
    const altered = landmarks.map((point, index) => index === 13 ? { ...point, x: 0.85, y: 0.8 } : point)
    const changed = measureJointAngles({ landmarks: altered, worldLandmarks: undefined }, 'image', 640, 480)[0]
    if (first.status !== 'available' || changed.status !== 'available') throw new Error('Expected synthetic angles')
    expect(changed.degrees).not.toBe(first.degrees)
    expect(app.render()).toContain(`Left shoulder${first.degrees.toFixed(1)}°`)
    selectVisualization('visualizationMode', 'standing')
    selectVisualization('visualizationView', 'front')
    expect(app.find('p', 'trial-view-mismatch')).toBeUndefined()
    selectVisualization('visualizationView', 'right_side')
    expect(content(app.find('p', 'trial-view-mismatch'))).toContain('Visualization view (Right Side) differs from trial')
    expect(app.find('select', 'cameraView').props.value).toBe('front')
    expect(app.find('button', 'Stop Recording').props.disabled).toBe(false)
    now = 105
    detectForVideo.mockReturnValueOnce({ landmarks: [altered], worldLandmarks: [] })
    app.tick(2)
    expect(mocks.renderSkeleton).toHaveBeenCalledTimes(2)
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(
      altered, measureJointAngles({ landmarks: altered, worldLandmarks: undefined }, 'image', 640, 480),
      'image',
    )
    expect(app.render()).not.toContain('Left shoulder')
    expect(selectVisualization('visualizationMode', 'general')).toContain(`Left shoulder${first.degrees.toFixed(1)}°`)
    click('Stop Recording')
    app.render()
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:trial')
    vi.stubGlobal('document', {
      body: { append: vi.fn() },
      createElement: () => ({ click: vi.fn(), remove: vi.fn() }),
    })
    click('Export CSV')
    const csv = await (createUrl.mock.calls[0][0] as Blob).text()
    expect(csv).toContain(`measurement,T001,B01,V001,105,2,neutral_standing,front,full,GPU,image,leftShoulder,${changed.degrees},available`)
    expect(csv.split('\n').filter((row) => row.startsWith('measurement,T001,B01,V001,105,2,'))).toHaveLength(6)
  })

  it('clears annotations on method changes and draws fresh World results with Lite image anchors', async () => {
    await start(camera(new Track()))
    app.tick(1)
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(
      landmarks, measureJointAngles({ landmarks, worldLandmarks: undefined }, 'image', 640, 480),
      'image',
    )
    app.find('select', 'measurementMethod').props.onChange!({ target: { value: 'world' } })
    expect(mocks.clearAngles).toHaveBeenCalledOnce()
    expect(mocks.renderSkeleton).toHaveBeenCalledTimes(1)

    mocks.acquire.mockReturnValueOnce({
      ready: Promise.resolve('CPU'),
      getLandmarker: () => ({ detectForVideo }),
      release: vi.fn(),
    })
    app.find('select', 'poseModel').props.onChange!({ target: { value: 'lite' } })
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith()
    app.render()
    await Promise.resolve()
    expect(app.render()).toContain('Model ready (CPU) · Lite')

    const world = landmarks.map((point, index) => ({ ...point, z: index === 13 ? 0.5 : 0 }))
    const expected = measureJointAngles({ landmarks, worldLandmarks: world }, 'world', 640, 480)
    detectForVideo.mockReturnValueOnce({ landmarks: [landmarks], worldLandmarks: [world] })
    app.tick(2)
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(landmarks, expected, 'world')
    expect(expected[0]).not.toEqual(
      measureJointAngles({ landmarks, worldLandmarks: world }, 'image', 640, 480)[0],
    )

    detectForVideo.mockReturnValueOnce({ landmarks: [], worldLandmarks: [] })
    app.tick(3)
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith()
    detectForVideo.mockReturnValueOnce({ landmarks: [landmarks], worldLandmarks: [world] })
    app.tick(4)
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(landmarks, expected, 'world')
    app.find('select', 'measurementMethod').props.onChange!({ target: { value: 'image' } })
    expect(mocks.clearAngles).toHaveBeenCalledTimes(2)
    app.tick(5)
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(
      landmarks, measureJointAngles({ landmarks, worldLandmarks: undefined }, 'image', 640, 480), 'image',
    )
    click('Stop Camera')
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith()
    expect(detectForVideo).toHaveBeenCalledTimes(5)
  })

  it.each(['listener', 'attachment'])('rolls back a failed %s and permits restart', async failure => {
    const first = new Track()
    const second = new Track()
    const stream = camera(first, second)
    if (failure === 'listener') {
      second.addEventListener.mockImplementationOnce(() => { throw new Error('listener failed') })
    } else {
      let source: unknown = null
      Object.defineProperty(app.video, 'srcObject', {
        get: () => source,
        set(value) {
          source = value
          if (value === stream) throw new Error('attachment failed')
        },
      })
    }
    getUserMedia.mockResolvedValueOnce(stream)
    await click('Start Camera')
    app.render()
    expect(app.video.srcObject).toBeNull()
    for (const track of [first, second]) {
      expect(track.stop).toHaveBeenCalledOnce()
      expect(track.removeEventListener).toHaveBeenCalledWith('ended', track.addEventListener.mock.calls[0][1])
    }
    await start(camera(new Track()))
    first.disconnect()
    app.tick(1)
    expect(app.render()).toContain('Landmarks: 33')
  })

  it('resumes on the remaining live track when a muted track ends', async () => {
    const track = new Track()
    await start(camera(track, new Track()))
    app.tick(1)
    track.setMuted(true)
    expect(app.pendingFrame()).toBeUndefined()
    track.disconnect()
    app.tick(2)
    expect(app.render()).toContain('Landmarks: 33')
  })

  it('waits for an initially muted track and removes interruption listeners on stop', async () => {
    const track = new Track()
    track.muted = true
    await start(camera(track))
    expect(app.pendingFrame()).toBeUndefined()
    track.setMuted(false)
    app.tick(1)
    expect(detectForVideo).toHaveBeenCalledOnce()
    click('Stop Camera')
    for (const [event, listener] of track.addEventListener.mock.calls) {
      expect(track.removeEventListener).toHaveBeenCalledWith(event, listener)
    }
    track.setMuted(true)
    track.setMuted(false)
    expect(app.pendingFrame()).toBeUndefined()
  })

  it.each(['mute', 'stall'])('clears display on %s without inventing rows or extending the trial', async interruption => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      const track = new Track()
      await start(camera(track))
      startRecording()
      app.tick(1)
      expect(app.render()).toContain('Recorded rows7')
      const stale = app.pendingFrame()
      if (interruption === 'mute') track.setMuted(true)
      now = 1505
      vi.advanceTimersByTime(1500)
      expect(app.render()).toContain('Landmarks: 0')
      expect(app.render()).not.toContain('Minimum landmark visibility')
      expect(app.render()).toContain('Recorded rows7')
      expect(app.find('button', 'Stop Recording').props.disabled).toBe(false)
      expect(mocks.renderSkeleton).toHaveBeenLastCalledWith()
      selectVisualization('visualizationMode', 'standing')
      selectVisualization('visualizationView', 'front')
      toggleReferenceLines(true)
      track.setMuted(false)
      stale(0, { presentedFrames: 2 } as VideoFrameCallbackMetadata)
      app.tick(1)
      expect(detectForVideo).toHaveBeenCalledOnce()
      expect(mocks.renderSkeleton).toHaveBeenLastCalledWith()
      app.tick(3)
      expect(app.render()).toContain('Recorded rows14')
      expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(landmarks, expect.any(Array), 'image')
      track.setMuted(true)
      now = 180000
      vi.advanceTimersByTime(178500)
      expect(app.render()).toContain('Duration limit reached')
      expect(app.render()).toContain('Recorded rows15')
    } finally {
      app.unmount()
      vi.useRealTimers()
    }
  })

  it('clears active trial timers and rejects pending camera callbacks on unmount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    try {
      await start(camera(new Track()))
      startRecording()
      const stale = app.pendingFrame()
      expect(vi.getTimerCount()).toBe(2)
      app.unmount()
      stale(0, { presentedFrames: 1 } as VideoFrameCallbackMetadata)
      expect(detectForVideo).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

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
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith(landmarks, expect.any(Array), 'image')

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
    expect(mocks.renderSkeleton).toHaveBeenLastCalledWith()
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
    app.find('select', 'poseModel').props.onChange!({ target: { value: 'lite' } })
    expect(app.render()).toContain('Loading model')
    expect(mocks.acquire).toHaveBeenLastCalledWith('lite')
    for (const [event, listener] of track.addEventListener.mock.calls) {
      if (listener === track.addEventListener.mock.calls[0][1]) expect(track.removeEventListener).not.toHaveBeenCalledWith(event, listener)
      else expect(track.removeEventListener).toHaveBeenCalledWith(event, listener)
    }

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
    click('Stop Camera')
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
