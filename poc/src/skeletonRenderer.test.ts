import { PoseLandmarker } from '@mediapipe/tasks-vision'
import type { NormalizedLandmark, PoseLandmarkerResult } from '@mediapipe/tasks-vision'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPoseDetection } from '../../shared/pose/poseDetection'
import { createSkeletonRenderer } from '../../shared/pose/skeletonRenderer'
import { channelKey } from '../../shared/pose/standingVisualization'
import { measureCobra } from '../../shared/pose/cobraMeasurements'
import { measureBridge } from '../../shared/pose/bridgeMeasurements'
import { standingDisplayCatalogue, measureStandingObservations, type StandingView } from '../../shared/standing/observations'

afterEach(() => vi.unstubAllGlobals())

function setup() {
  const context = {
    strokeStyle: '', fillStyle: '', lineWidth: 0, lineCap: '',
    setTransform: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
    beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), setLineDash: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    fillRect: vi.fn(), fillText: vi.fn(),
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

function postureLandmarks() {
  const points = headAndShoulders()
  points[23] = landmark(0.125, 0.75, 0.70)
  points[24] = landmark(0.375, 0.875)
  return points
}

function rays(start: number, end: number, length = 50) {
  const endpoint = (degrees: number) => {
    const radians = degrees * Math.PI / 180
    return landmark(0.5 + length * Math.cos(radians) / 240, 0.5 + length * Math.sin(radians) / 180)
  }
  return [endpoint(start), landmark(0.5, 0.5), endpoint(end)] as const
}

function recordStrokes(context: ReturnType<typeof setup>['context']) {
  const strokes: { color: string; width: number; dash: number[]; lines: number[][] }[] = []
  let lines: number[][] = []
  let dash: number[] = []
  context.setLineDash.mockImplementation(value => { dash = value })
  context.beginPath.mockImplementation(() => { lines = [] })
  context.lineTo.mockImplementation((x, y) => { lines.push([x, y]) })
  context.stroke.mockImplementation(() => {
    strokes.push({ color: context.strokeStyle, width: context.lineWidth, dash, lines })
  })
  return strokes
}

describe('Selected Standing angles', () => {
  function scene(view: StandingView = 'left-lateral') {
    const env = setup()
    const renderer = env.create({ staticAngleLabels: true, bodyGuide: true })
    const views = { anterior: 'front', posterior: 'rear', 'left-lateral': 'left_side', 'right-lateral': 'right_side' } as const
    renderer.setVisualization('standing', views[view])
    renderer.setReferenceLinesVisible(true)
    renderer.setDeviationLinesVisible(true)
    renderer.setStandingSelection([])
    const p = Array.from({ length: 33 }, () => landmark(.5, .5))
    p[7] = landmark(.25, .1)
    p[11] = landmark(.25, .25)
    p[12] = landmark(.75, .5)
    p[23] = landmark(.5, .5)
    p[24] = landmark(.75, .5)
    p[25] = landmark(.5, .75)
    p[27] = landmark(.625, .875)
    p[31] = landmark(.75, .875)
    const rows = standingDisplayCatalogue(view)
    const select = (...proxies: string[]) => renderer.setStandingSelection(
      rows.filter(row => proxies.includes(row.proxy)).map(channelKey))
    let valid = true
    function render() {
      const size = { width: env.video.videoWidth, height: env.video.videoHeight }
      const observations = measureStandingObservations(view, size, p)
      renderer.render(p, undefined, undefined, { size, view, observations, isCurrent: () => valid })
      return observations
    }
    const arcs = () => env.context.arc.mock.calls.filter(call => call.length === 6)
    return { ...env, renderer, p, select, render, arcs, expire: () => { valid = false } }
  }

  function closeScene(view: StandingView) {
    const s = scene(view)
    Object.assign(s.size, { width: 240, height: 144 })
    Object.assign(s.video, { videoWidth: 400, videoHeight: 240 })
    s.p.forEach(point => { point.visibility = 0 })
    for (const [index, x, y] of [
      [7, .469, .1], [8, .531, .1], [11, .405, .22], [12, .595, .222],
      [15, .315, .416], [16, .745, .416], [23, .437, .5], [24, .563, .5],
      [25, .427, .717], [26, .573, .727], [27, .423, .922], [28, .577, .922],
      [31, .368, .945], [32, .632, .945],
    ]) s.p[index] = landmark(x, y)
    return { ...s, keys: standingDisplayCatalogue(view).map(channelKey) }
  }

  it.each([false, true])('keeps Select All labels clear of ear and wrist markers (all landmarks=%s)', all => {
    const { renderer, render, context, keys } = closeScene('anterior')
    renderer.setAllLandmarksVisible(all)
    renderer.setStandingSelection(keys)
    render()
    expect(context.fillText.mock.calls.map(([text]) => text)).toContain('Ear 0.0°')
    const markers = context.arc.mock.calls.filter(call => call.length === 5)
    expect(markers.length).toBeGreaterThan(0)
    for (const [x, y, w, h] of context.fillRect.mock.calls) {
      for (const [cx, cy, radius] of markers) {
        const distance = Math.hypot(Math.max(x - cx, 0, cx - x - w), Math.max(y - cy, 0, cy - y - h))
        expect.soft(distance).toBeGreaterThan(radius + .75)
      }
    }
    expect(context.fillText.mock.invocationCallOrder[0]).toBeGreaterThan(context.stroke.mock.invocationCallOrder.at(-1)!)
  })

  it.each(['anterior', 'posterior', 'left-lateral', 'right-lateral'] as const)(
    'keeps close %s labels inside the video and separate through selection changes', view => {
      const { renderer, keys, browser, context, render, size } = closeScene(view)
      size.width = 280 // 20 CSS pixels of letterbox at each side
      browser.devicePixelRatio = 2
      renderer.setMirrored(true)
      render()
      const individual = keys.map(key => {
        vi.clearAllMocks()
        renderer.setStandingSelection([key])
        expect(context.fillText).toHaveBeenCalledTimes(1)
        return context.fillText.mock.calls[0][0]
      })
      vi.clearAllMocks()
      renderer.setStandingSelection(keys)
      expect(context.fillText.mock.calls.map(([text]) => text)).toEqual(individual)
      const boxes = context.fillRect.mock.calls
      expect(boxes).toHaveLength(keys.length)
      for (const [i, [x, y, w, h]] of boxes.entries()) {
        expect(x).toBeGreaterThanOrEqual(20)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(x + w).toBeLessThanOrEqual(260)
        expect(y + h).toBeLessThanOrEqual(144)
        for (const [a, b, width, height] of boxes.slice(0, i)) {
          expect(x + w <= a || a + width <= x || y + h <= b || b + height <= y).toBe(true)
        }
      }
      vi.clearAllMocks()
      renderer.setStandingSelection([])
      expect(context.clearRect).toHaveBeenCalled()
      expect(context.fillText).not.toHaveBeenCalled()
      expect(context.fillRect).not.toHaveBeenCalled()
    })

  it.each([7.99, 8.01])('preserves angle geometry across the compact radius transition at %f', radius => {
    const { p, select, render, context, arcs } = scene()
    p[27] = landmark(.5, .5)
    p[25] = landmark(.5 + radius / (.38 * 240), .5)
    select('ankle-knee')
    const strokes = recordStrokes(context)
    render()
    expect(arcs()).toHaveLength(1)
    const [x, y, actual, start, end] = arcs()[0]
    expect([x, y]).toEqual([160, 90])
    expect(actual).toBeCloseTo(radius, 7)
    expect(start).toBeCloseTo(-Math.PI / 2)
    expect(end).toBeCloseTo(0)
    const red = strokes.find(s => s.color === '#EF4444')!
    expect(red.lines[0][0]).toBeCloseTo(160 + radius / .38)
    expect(strokes.some(s => s.color === '#39e2ed')).toBe(radius >= 8)
  })

  it.each([0, .001, .15])('keeps shoulder reference and segment centered at delta y=%f', delta => {
    const { p, context, render, select, arcs, renderer, browser, size, resize } = scene('anterior')
    p[12] = landmark(.75, .25 + delta)
    select('shoulder')
    const strokes = recordStrokes(context)
    render()
    const green = strokes.findIndex(s => s.color === '#22C55E')
    const guideLength = Math.hypot(120, delta * 180) + 24
    expect(strokes[green - 2].color).toBe('#A855F7')
    expect(strokes.slice(green - 1, green + 3)).toEqual([
      { color: '#111827', width: 10, dash: [9, 6], lines: [[expect.closeTo(100 + guideLength, 7), 45]] },
      { color: '#22C55E', width: 8, dash: [9, 6], lines: [[expect.closeTo(100 + guideLength, 7), 45]] },
      { color: '#111827', width: 5, dash: [], lines: [[220, 180 * (.25 + delta)]] },
      { color: '#EF4444', width: 3, dash: [], lines: [[220, 180 * (.25 + delta)]] },
    ])
    expect(strokes.at(-1)?.color).toBe('#FFFFFF')
    expect(arcs()).toHaveLength(delta ? 1 : 0)
    renderer.setMirrored(true)
    size.width = 400
    browser.devicePixelRatio = 2
    strokes.length = 0
    resize()
    expect(context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
    expect(strokes.find(s => s.color === '#22C55E')?.lines)
      .toEqual([[expect.closeTo(260 - guideLength, 7), expect.closeTo(45, 7)]])
    expect(strokes.find(s => s.color === '#EF4444')?.lines).toEqual([[140, 180 * (.25 + delta)]])
  })

  it('keeps a short shin and its arc in one red stroke and removes both on landmark loss', () => {
    const { p, select, render, context, arcs } = scene('right-lateral')
    p[26] = landmark(.6, .7)
    p[28] = landmark(.61, .78)
    select('ankle-knee')
    const strokes = recordStrokes(context)
    render()
    expect(arcs()).toHaveLength(1)
    expect(strokes.slice(-3).map(s => s.color)).toEqual(['#111827', '#EF4444', '#FFFFFF'])
    const red = strokes.findIndex(s => s.color === '#EF4444')
    const arc = context.arc.mock.calls.findIndex(call => call.length === 6)
    expect(context.arc.mock.invocationCallOrder[arc]).toBeLessThan(context.stroke.mock.invocationCallOrder[red])
    strokes.length = 0
    p[26].visibility = 0
    vi.clearAllMocks()
    render()
    expect(arcs()).toHaveLength(0)
    expect(strokes.some(s => s.color === '#22C55E' || s.color === '#EF4444')).toBe(false)
  })

  it.each(['anterior', 'posterior', 'left-lateral', 'right-lateral'] as const)(
    'renders every %s channel alone, together and clears stale strokes', view => {
      const { renderer, render, p, context, expire, resize } = scene(view)
      p.forEach((_, i) => { p[i] = landmark((i % 2 ? .2 : .65) + i * .002, .02 + i * .028) })
      const keys = standingDisplayCatalogue(view).map(channelKey)
      expect(keys).toHaveLength(view.endsWith('lateral') ? 5 : 8)
      const strokes = recordStrokes(context)
      const colors = () => strokes.map(s => s.color).filter(c => c === '#22C55E' || c === '#EF4444')
      render()
      expect(colors()).toEqual([])
      for (const key of keys) {
        strokes.length = 0
        renderer.setStandingSelection([key])
        expect(colors()).toEqual(['#22C55E', '#EF4444'])
      }
      strokes.length = 0
      renderer.setStandingSelection(keys)
      expect(colors()).toEqual([...keys.map(() => '#22C55E'), ...keys.map(() => '#EF4444')])
      strokes.length = 0
      renderer.setStandingSelection([])
      expect(colors()).toEqual([])
      renderer.setStandingSelection(keys)
      expire()
      strokes.length = 0
      resize()
      expect(colors()).toEqual([])
    })

  it.each([['Cobra', measureCobra], ['Bridge', measureBridge]] as const)(
    'preserves %s drawing styles and unextended included rays', (_, measure) => {
      const { create, context } = setup()
      const renderer = create()
      const size = { width: 640, height: 480 }
      const p = Array.from({ length: 33 }, (_, i) => landmark(.2 + .01 * i, .02 + .0008 * i * i))
      const { drawings } = measure(size, p, 'left')
      const drawing = drawings.find(d => d.reference === 'included')!
      renderer.setStandingSelection([drawing.key])
      const strokes = recordStrokes(context)
      renderer.render(p, undefined, undefined, { size, drawings, isCurrent: () => true })
      const [reference, segment] = strokes.slice(-2)
      expect(reference).toMatchObject({ color: '#ced5df', width: 1.5, dash: [5, 4] })
      expect(segment).toMatchObject({ color: '#39e2ed', width: 2, dash: [] })
      expect(reference.lines[0][0]).toBeCloseTo(40 + drawing.proximal!.x * 240)
      expect(reference.lines[0][1]).toBeCloseTo(drawing.proximal!.y * 180)
      expect(segment.lines[0]).toEqual([40 + drawing.end.x * 240, drawing.end.y * 180])
      expect(strokes.some(s => ['#22C55E', '#EF4444', '#111827'].includes(s.color))).toBe(false)
    })

  it('keeps the accepted skeleton, rays and values detached until the next frame', () => {
    const control = scene('anterior')
    const actual = scene('anterior')
    control.render()
    const values = actual.render()
    Object.assign(actual.p[12], { y: .1, visibility: 0 })
    Object.assign(values.find(row => row.proxy === 'shoulder')!, { value: 99 })
    for (const step of ['selection', 'mirror', 'resize', 'DPR']) {
      vi.clearAllMocks()
      for (const s of [control, actual]) {
        if (step === 'selection') s.select('shoulder', 'hip')
        if (step === 'mirror') s.renderer.setMirrored(true)
        if (step === 'resize') {
          s.size.width = 400
          s.resize()
        }
        if (step === 'DPR') {
          s.browser.devicePixelRatio = 2
          s.queries[0].dispatchEvent(new Event('change'))
        }
      }
      expect(actual.context.fillText.mock.calls[0][0]).toBe('Shoulders 20.6°')
      for (const key of ['moveTo', 'lineTo', 'arc', 'fillText'] as const) {
        expect(actual.context[key].mock.calls).toEqual(control.context[key].mock.calls)
      }
    }
    vi.clearAllMocks()
    actual.render()
    expect(actual.context.fillText.mock.calls.map(c => c[0])).toEqual(['Hips 0.0°'])
    actual.renderer.clearStandingFrame()
    vi.clearAllMocks()
    actual.resize()
    expect(actual.context.arc).toHaveBeenCalled()
    expect(actual.context.fillText).not.toHaveBeenCalled()
  })

  const boundaries = [
    [11, .8, .3, .2, .55, 'Shoulders 17.4°'],
    [11, .8, .55, .2, .3, 'Shoulders -17.4°'],
    [11, .8, .3, .2, .3, 'Shoulders 0.0°'],
    [11, .5, .2, .5, .8, 'Shoulders 90.0°'],
    [23, .5, .1, .5001, .8, 'L Trunk 180.0°'],
    [23, .5, .1, .4999, .8, 'L Trunk -180.0°'],
    [23, .5, .1, .5, .8, 'L Trunk 180.0°'],
    [25, .5, .5, .5001, .1, 'L Knee -180.0°'],
    [25, .5, .5, .4999, .1, 'L Knee 180.0°'],
    [25, .5, .5, .5, .9, 'L Knee 0.0°'],
    [27, .5, .5, .5, .9, 'L Ankle 180.0°'],
    [27, .5, .5, .5001, .9, 'L Ankle 180.0°'],
    [27, .5, .5, .5, .2, 'L Ankle 0.0°'],
    [27, .5, .5, .3, .5, 'L Ankle 90.0°'],
  ] as const

  describe.each([false, true])('boundary rays mirrored=%s', mirrored => {
    it.each(boundaries)('joint %i from (%f,%f) to (%f,%f) renders %s', (index, ax, ay, bx, by, label) => {
      const { p, select, renderer, render, context, arcs } = scene(index === 11 ? 'anterior' : 'left-lateral')
      if (index === 25) p[23] = landmark(.5, .15)
      if (index === 27) p[25] = landmark(.5, .15)
      p[index] = landmark(ax, ay)
      p[({ 11: 12, 23: 11, 25: 27, 27: 31 })[index]] = landmark(bx, by)
      select(({ 11: 'shoulder', 23: 'hip-shoulder', 25: 'hip-knee-ankle', 27: 'knee-ankle-foot-index' })[index])
      renderer.setMirrored(mirrored)
      render()
      const projectX = (x: number) => 40 + 240 * (mirrored ? 1-x : x)
      const x = projectX(ax), y = ay*180
      const [rx, ry] = context.lineTo.mock.calls.at(index === 25 ? -3 : -2)!
      const [ex, ey] = context.lineTo.mock.calls.at(-1)!
      expect(ex).toBeCloseTo(projectX(bx), 7)
      expect(ey).toBeCloseTo(by*180, 7)
      const length = Math.hypot(rx-x, ry-y)
      expect(length).toBeCloseTo(index === 27 ? Math.hypot(projectX(.5) - x, .15 * 180 - y)
        : Math.hypot(ex - x, ey - y) + 24, 7)
      expect((rx-x)/length).toBeCloseTo(index === 11 ? (bx < ax ? -1 : 1)*(mirrored ? -1 : 1) : 0, 7)
      expect((ry-y)/length).toBeCloseTo(index === 11 ? 0 : index === 25 ? 1 : -1, 7)
      expect(context.fillText.mock.calls[0][0]).toBe(label)
      const degrees = Number(label.split(' ').at(-1)!.slice(0,-1))
      if (!degrees) {
        expect(arcs()).toHaveLength(0)
        return
      }
      expect(arcs()).toHaveLength(1)
      const [cx, cy, , start, end, reverse] = arcs()[0]
      expect(cx).toBeCloseTo(x)
      expect(cy).toBeCloseTo(y)
      for (const [tx, ty, angle] of [[rx, ry, start], [ex, ey, end]]) {
        const size = Math.hypot(tx-x, ty-y)
        expect(Math.cos(angle)).toBeCloseTo((tx-x)/size, 7)
        expect(Math.sin(angle)).toBeCloseTo((ty-y)/size, 7)
      }
      expect(reverse).toBe(end < start)
      if (bx === ax && degrees === 180) expect(reverse).toBe(mirrored)
      expect(Math.abs(Math.abs(end-start)*180/Math.PI - Math.abs(degrees))).toBeLessThan(.05)
    })
  })

  it('suppresses legacy guides by default, updates selections and keeps a clean skeleton', () => {
    const { render, context, select, arcs } = scene('anterior')
    const colors: string[] = []
    context.stroke.mockImplementation(() => { colors.push(context.strokeStyle) })
    render()
    expect(colors).toContain('#A855F7')
    expect(colors).not.toContain('#22C55E')
    expect(colors).not.toContain('#ff795e')
    expect(context.fillText).not.toHaveBeenCalled()
    select('shoulder', 'hip')
    expect(arcs()).toHaveLength(1)
    expect(context.fillText.mock.calls.map(c => c[0])).toEqual(['Shoulders 20.6°', 'Hips 0.0°'])
    expect(context.setLineDash).toHaveBeenCalledWith([9, 6])
    expect(context.lineTo).toHaveBeenCalledWith(220, 90)
    expect(arcs()[0][3]).toBe(0)
    expect(arcs()[0][4]).toBeCloseTo(Math.atan2(45, 120))
    vi.clearAllMocks()
    select()
    expect(context.clearRect).toHaveBeenCalled()
    expect(context.arc).toHaveBeenCalled()
    expect(context.fillText).not.toHaveBeenCalled()
    expect(arcs()).toHaveLength(0)
  })

  it.each([
    ['hip-shoulder', 'L Trunk -53.1°', 160, 90, -Math.PI / 2, -Math.atan2(60, 45)],
    ['hip-knee-ankle', 'L Knee -53.1°', 160, 135, Math.PI / 2, -Math.atan2(30, 22.5)],
    ['knee-ankle-foot-index', 'L Ankle 143.1°', 190, 157.5, Math.atan2(-22.5, -30), -Math.atan2(-22.5, -30)],
  ] as const)('draws the correct rays, sweep and mirrored sign for %s', (proxy, label, x, y, start, sweep) => {
    const { renderer, context, render, select, arcs } = scene()
    select(proxy)
    render()
    expect(arcs()).toHaveLength(1)
    expect(arcs()[0].slice(0, 2)).toEqual([x, y])
    expect(arcs()[0][3]).toBeCloseTo(start)
    expect(arcs()[0][4] - arcs()[0][3]).toBeCloseTo(sweep)
    expect(context.fillText.mock.calls[0][0]).toBe(label)
    renderer.setMirrored(true)
    expect(arcs()[1][0]).toBeCloseTo(320 - x)
    expect(arcs()[1][4] - arcs()[1][3]).toBeCloseTo(-sweep)
    expect(context.fillText.mock.calls[1][0]).toBe(label)
  })

  it('reprojects inside the letterbox and never resurrects expired or resized geometry', () => {
    const { renderer, context, render, select, arcs, size, resize, browser, queries, expire, video } = scene()
    select('hip-shoulder')
    render()
    size.height = 400
    resize()
    expect(context.rect).toHaveBeenLastCalledWith(0, 80, 320, 240)
    expect(arcs().at(-1)?.slice(0, 2)).toEqual([160, 200])
    browser.devicePixelRatio = 2
    queries.at(-1)!.dispatchEvent(new Event('change'))
    expect(context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
    expect(arcs().at(-1)?.slice(0, 2)).toEqual([160, 200])
    vi.clearAllMocks()
    video.videoWidth = 480
    resize()
    video.videoWidth = 640
    resize()
    expect(arcs()).toHaveLength(0)
    render()
    expire()
    vi.clearAllMocks()
    resize()
    expect(context.arc).toHaveBeenCalled()
    expect(arcs()).toHaveLength(0)
    renderer.setMirrored(true)
    select('hip-knee-ankle')
    expect(context.fillText).not.toHaveBeenCalled()
  })

  it('clears a failed channel, an invalidated frame and an empty pose without stale redraw', () => {
    const { renderer, render, select, context, p, resize } = scene()
    select('hip-shoulder', 'hip-knee-ankle')
    render()
    expect(context.fillText).toHaveBeenCalledTimes(2)
    p[11].visibility = .6
    vi.clearAllMocks()
    render()
    expect(context.fillText.mock.calls.map(c => c[0])).toEqual(['L Knee -53.1°'])
    vi.clearAllMocks()
    renderer.clearStandingFrame()
    resize()
    expect(context.fillText).not.toHaveBeenCalled()
    expect(context.lineTo).toHaveBeenCalled()
    render()
    vi.clearAllMocks()
    renderer.render()
    resize()
    expect(context.fillText).not.toHaveBeenCalled()
    expect(context.lineTo).not.toHaveBeenCalled()
  })
})

describe('Skeleton renderer', () => {
  const views = ['front', 'rear', 'left_side', 'right_side'] as const

  it('keeps the skeleton when landmark markers are hidden and drops old coordinates on a video resize', () => {
    const s = setup()
    const renderer = s.create()
    renderer.setLandmarkMarkersVisible(false)
    renderer.render(headAndShoulders())
    expect(s.context.lineTo).toHaveBeenCalled()
    expect(s.context.arc).not.toHaveBeenCalled()
    vi.clearAllMocks()
    s.video.videoWidth = 480
    s.video.dispatchEvent(new Event('resize'))
    expect(s.context.clearRect).toHaveBeenCalled()
    expect(s.context.lineTo).not.toHaveBeenCalled()
    s.video.videoWidth = 640
    renderer.setLandmarkMarkersVisible(true)
    expect(s.context.arc).not.toHaveBeenCalled()
    renderer.render(headAndShoulders())
    expect(s.context.arc).toHaveBeenCalledTimes(4)
    renderer.dispose()
  })

  it('updates mirror and skeleton visibility while preserving separately enabled static guides', () => {
    const { create, context } = setup()
    const renderer = create()
    renderer.setVisualization('standing', 'front')
    renderer.setReferenceLinesVisible(true)
    renderer.setDeviationLinesVisible(true)
    renderer.render(postureLandmarks())
    const markerX = context.arc.mock.calls[0][0]
    context.arc.mockClear()
    renderer.setMirrored(true)
    expect(context.arc.mock.calls[0][0]).toBeCloseTo(320 - markerX)

    const colors: string[] = []
    context.arc.mockClear()
    context.stroke.mockImplementation(() => { colors.push(context.strokeStyle) })
    renderer.setStaticSkeletonVisible(false)
    expect(context.arc).not.toHaveBeenCalled()
    expect(colors).toEqual(['#22C55E', '#EF4444'])
    renderer.dispose()
  })

  it('labels the visible static angles only when the execution view opts in', () => {
    const { create, context, size } = setup()
    size.width = 700
    size.height = 500
    const renderer = create({ staticAngleLabels: true })
    renderer.setVisualization('standing', 'left_side')
    renderer.setReferenceLinesVisible(true)
    renderer.setDeviationLinesVisible(true)
    renderer.render(postureLandmarks())
    expect(context.fillText.mock.calls.map(([label]) => label)).toEqual([expect.stringMatching(/^Trunk inclination [\d.]+°$/)])

    const obscured = postureLandmarks()
    obscured[23] = landmark(0.125, 0.75, 0.1)
    context.fillText.mockClear()
    renderer.render(obscured)
    expect(context.fillText).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it.each([['rear', 160], ['left_side', 100], ['right_side', 220]] as const)(
    'anchors the standing camera guide to the visible ankles in %s', (view, guideX) => {
      const { create, context } = setup()
      const renderer = create({ bodyGuide: true })
      const points = Array<NormalizedLandmark | undefined>(33).fill(undefined)
      for (const [index, x, y] of [[7, 0.25, 0.1], [8, 0.75, 0.1], [27, 0.25, 0.9], [28, 0.75, 0.9]]) {
        points[index] = landmark(x, y)
      }
      renderer.setVisualization('standing', view)
      renderer.setReferenceLinesVisible(true)
      renderer.render(points)
      expect(context.moveTo.mock.calls[0]).toEqual([guideX, 18])
      expect(context.lineTo.mock.calls[0]).toEqual([guideX, 162])
      renderer.dispose()
    },
  )

  it.each((['standing', 'sitting'] as const).flatMap(mode => views.map(view => [mode, view] as const)))(
    'draws and connects all visible landmarks in %s %s', (mode, view) => {
      const { create, context } = setup()
      const renderer = create()
      const points = Array.from({ length: 33 }, (_, i) => landmark(0.15 + i * 0.02, 0.15 + i * 0.015))
      const colors: string[] = []
      const connections: number[][] = []
      let from: number[] = []
      context.stroke.mockImplementation(() => { colors.push(context.strokeStyle) })
      context.moveTo.mockImplementation((x, y) => { from = [x, y] })
      context.lineTo.mockImplementation((x, y) => {
        if (context.strokeStyle === '#A855F7') connections.push([...from, x, y])
      })
      renderer.setVisualization(mode, view)
      renderer.setReferenceLinesVisible(true)
      renderer.setDeviationLinesVisible(true)
      renderer.render(points)
      const focusedCount = view === 'front' || view === 'rear' ? 10 : 5
      expect(context.arc).toHaveBeenCalledTimes(focusedCount)

      context.arc.mockClear()
      colors.length = 0
      connections.length = 0
      renderer.setAllLandmarksVisible(true)
      expect(context.arc).toHaveBeenCalledTimes(33)
      expect(colors).toEqual(expect.arrayContaining(['#22C55E', '#EF4444']))
      const projected = ({ x, y }: NormalizedLandmark) => [40 + x * 240, y * 180]
      const fullSkeleton = PoseLandmarker.POSE_CONNECTIONS.map(({ start, end }) => [
        ...projected(points[start]), ...projected(points[end]),
      ])
      expect(connections.slice(0, fullSkeleton.length)).toEqual(fullSkeleton)

      context.arc.mockClear()
      connections.length = 0
      renderer.render([landmark(0.5, 0.5, 0.1), landmark(1.1, 0.5), ...points.slice(2)])
      expect(context.arc).toHaveBeenCalledTimes(31)
      const visibleConnections = fullSkeleton.filter((_, i) => {
        const { start, end } = PoseLandmarker.POSE_CONNECTIONS[i]
        return start >= 2 && end >= 2
      })
      expect(connections.slice(0, visibleConnections.length)).toEqual(visibleConnections)

      colors.length = 0
      context.arc.mockClear()
      renderer.setStaticSkeletonVisible(false)
      expect(colors).not.toContain('#A855F7')
      expect(context.arc).toHaveBeenCalledTimes(31)

      context.arc.mockClear()
      renderer.setAllLandmarksVisible(false)
      expect(context.arc).not.toHaveBeenCalled()
      renderer.dispose()
    },
  )

  const available = (degrees: number) => ({
    status: 'available', degrees, quality: { status: 'passed', minimumVisibility: 1 },
  } as const)

  it.each([false, true])('redraws the view policy from the current frame with mirrored=%s', (mirrored) => {
    const s = setup()
    s.size.width = 680
    s.size.height = 480
    const renderer = s.create({ mirrored })
    const points = postureLandmarks()
    points[25] = landmark(0.2, 0.82)
    points[26] = landmark(0.6, 0.82)
    points[27] = landmark(0.25, 0.95)
    points[28] = landmark(0.7, 0.95)
    const measurements = [11, 22, 33, 44, 55, 66].map(available)
    renderer.setReferenceLinesVisible(true)
    renderer.setDeviationLinesVisible(true)
    renderer.setVisualization('standing', '')
    renderer.render(points, measurements, 'image')
    expect(s.context.setLineDash).not.toHaveBeenCalled()
    expect(s.context.fillText).not.toHaveBeenCalled()
    expect(s.context.arc.mock.calls).toHaveLength(points.filter(Boolean).length)
    expect(s.context.lineTo).toHaveBeenCalled()

    s.context.arc.mockClear()
    renderer.setVisualization('sitting', 'left_side')
    expect(s.context.arc.mock.calls.map(([x]) => x)).toEqual(
      [7, 11, 23, 25, 27].map(i => 20 + 640 * (mirrored ? 1 - points[i]!.x : points[i]!.x)),
    )
    expect(s.context.fillText).not.toHaveBeenCalled()
    renderer.setVisualization('general', '')
    expect(s.context.fillText).toHaveBeenCalled()
    expect(s.context.arc.mock.calls.some(call => call.length === 6)).toBe(true)
    renderer.render()
    s.context.fillText.mockClear()
    s.context.setLineDash.mockClear()
    s.context.arc.mockClear()
    renderer.setVisualization('general', '')
    s.resize()
    expect(s.context.fillText).not.toHaveBeenCalled()
    expect(s.context.setLineDash).not.toHaveBeenCalled()
    expect(s.context.arc).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it.each((['standing', 'sitting'] as const).flatMap(mode => views.map(view => [mode, view] as const)))(
    'renders independent static layers for %s %s', (mode, view) => {
      const s = setup()
      const c = s.context
      const renderer = s.create()
      const points = Array.from({ length: 33 }, () => landmark(0.1, 0.1))
      const indices = [7, 8, 11, 12, 23, 24, 25, 26, 27, 28]
      indices.forEach((id, i) => { points[id] = landmark(i % 2 ? 0.75 : 0.25, Math.floor(i / 2) / 4) })
      points[12].y = 0.5
      const bilateral = view === 'front' || view === 'rear'
      const xs = bilateral ? [100, 220] : [view === 'left_side' ? 100 : 220]
      const trunk = [160, 90, 160, 67.5]
      const alignments = bilateral ? [[100, 45, 220, 90], [100, 90, 220, 90], trunk] : [trunk]
      const legs = xs.flatMap(x => [[x, 90, x, 135], [x, 135, x, 180]])
      const neck = bilateral ? [160, 0, 160, 67.5] : [xs[0], 0, xs[0], xs[0] === 100 ? 45 : 90]
      const lines: Record<string, number[][]> = {}
      let start: number[] = []
      c.moveTo.mockImplementation((x, y) => { start = [x, y] })
      c.lineTo.mockImplementation((x, y) => {
        const color = c.strokeStyle
        expect(c.lineWidth).toBe(color === '#22C55E' ? 2 : 3)
        expect(c.lineCap).toBe('round')
        lines[color] ??= []
        lines[color].push([...start, x, y])
      })
      renderer.setVisualization(mode, view)
      renderer.render(points, Array(6).fill(available(45)), 'image')
      for (const [green, red] of [[true, false], [true, true], [false, true], [false, false]]) {
        for (const key of Object.keys(lines)) delete lines[key]
        c.arc.mockClear()
        renderer.setReferenceLinesVisible(green)
        renderer.setDeviationLinesVisible(red)
        expect(lines['#A855F7']).toEqual(bilateral
          ? [...legs, neck, ...(red ? [] : alignments)]
          : [neck, ...legs, ...(red ? [] : alignments)])
        expect(lines['#EF4444']).toEqual(red ? alignments : undefined)
        const guides = lines['#22C55E'] ?? []
        expect(guides).toHaveLength(green ? alignments.length : 0)
        if (green) {
          expect(guides.at(-1)).toEqual([160, 91.125, 160, 66.375])
          if (bilateral) {
            const [a, b, d, e] = guides[0]
            expect([a + d, b, e]).toEqual([320, 67.5, 67.5])
            expect(a).toBeGreaterThan(40)
            expect(a).toBeLessThan(100)
            expect(guides[1]).toEqual([88, 90, 232, 90])
          }
        }
        expect(c.arc.mock.calls).toEqual(indices.filter(i => xs.includes(points[i].x * 240 + 40))
          .map(i => [points[i].x * 240 + 40, points[i].y * 180, 4.5, 0, 2 * Math.PI]))
        expect([c.fillStyle, c.strokeStyle, c.lineWidth]).toEqual(['#A855F7', '#FFFFFF', 1.5])
      }
      expect(c.rect).toHaveBeenCalledWith(40, 0, 240, 180)
      expect(c.clip).toHaveBeenCalled()
      expect(c.setLineDash).not.toHaveBeenCalled()
      expect(c.fillText).not.toHaveBeenCalled()
      expect(c.fillRect).not.toHaveBeenCalled()
      renderer.dispose()
    },
  )

  it('drops invalid bilateral geometry without substituting a side and clears on pose loss', () => {
    const s = setup()
    const renderer = s.create()
    renderer.setVisualization('standing', 'left_side')
    renderer.setReferenceLinesVisible(true)
    renderer.setDeviationLinesVisible(true)
    const points = postureLandmarks()
    renderer.render(points)
    expect(s.context.lineTo).toHaveBeenCalledTimes(3)
    points[24]!.visibility = 0.69
    s.context.lineTo.mockClear()
    renderer.render(points)
    expect(s.context.lineTo).toHaveBeenCalledTimes(1)
    points[7]!.x = -0.1
    s.context.lineTo.mockClear()
    renderer.render(points)
    renderer.render()
    s.resize()
    expect(s.context.lineTo).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it.each([false, true])('draws same-frame labelled deviations and the shorter guide arcs with mirrored=%s', (mirrored) => {
    const s = setup()
    s.size.width = 680
    s.size.height = 480
    const renderer = s.create({ mirrored })
    const points = postureLandmarks()
    points[11] = landmark(0.2, 0.2)
    points[12] = landmark(0.6, 0.4)
    points[23] = landmark(0.3, 0.8)
    points[24] = landmark(0.7, 0.6)
    renderer.render(points, [available(51)], 'world')
    expect(s.context.fillText.mock.calls.map(([text]) => text)).toEqual(['51.0°'])
    s.context.fillText.mockClear()
    s.context.fillRect.mockClear()
    s.context.arc.mockClear()
    s.context.lineTo.mockClear()

    renderer.setDeviationLinesVisible(true)
    expect(s.context.setLineDash).toHaveBeenCalledExactlyOnceWith([6, 4])
    expect(s.context.rect).toHaveBeenLastCalledWith(20, 0, 640, 480)
    const hipGuideX = 340
    expect(s.context.lineTo.mock.calls[0]).toEqual([hipGuideX, 480])
    expect(s.context.lineTo.mock.calls[1][0]).toBe(660)
    expect(s.context.lineTo.mock.calls[1][1]).toBeCloseTo(336)
    expect(s.context.lineTo.mock.calls[2][1]).toBeCloseTo(144)

    const arcs = s.context.arc.mock.calls.filter((call) => call.length === 6)
    expect(arcs).toHaveLength(3)
    for (const [index, expected] of [20.556, 20.556, 18.435].entries()) {
      const [, , , start, end] = arcs[index]
      expect(Math.abs(end - start) * 180 / Math.PI).toBeCloseTo(expected)
    }
    expect(arcs[0][0]).toBeCloseTo(mirrored ? 404 : 276)
    expect(arcs[0][1]).toBeCloseTo(144)
    expect(arcs[0][3]).toBe(mirrored ? Math.PI : 0)
    expect(arcs[0][5]).toBe(mirrored)
    expect(arcs[2][3]).toBe(-Math.PI / 2)
    expect(s.context.fillText.mock.calls.map(([text]) => text)).toEqual([
      '51.0°', 'Shoulder alignment tilt 20.6°', 'Hip alignment tilt 20.6°', 'Trunk inclination 18.4°',
    ])
    const boxes = s.context.fillRect.mock.calls
    for (const [i, [x, y, width, height]] of boxes.entries()) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x + width).toBeLessThanOrEqual(s.size.width)
      for (const [otherX, otherY, otherWidth, otherHeight] of boxes.slice(0, i)) {
        expect(x + width <= otherX || otherX + otherWidth <= x ||
          y + height <= otherY || otherY + otherHeight <= y).toBe(true)
      }
    }
    s.context.setLineDash.mockClear()
    s.context.lineTo.mockClear()
    renderer.setReferenceLinesVisible(true)
    expect(s.context.setLineDash).toHaveBeenCalledOnce()
    expect(s.context.lineTo.mock.calls.filter(([x, y]) => x === hipGuideX && y === 480)).toHaveLength(1)
    s.browser.devicePixelRatio = 2
    s.queries[0].dispatchEvent(new Event('change'))
    expect(s.context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
    s.size.width = 340
    s.size.height = 240
    s.resize()
    const resizedArcs = s.context.arc.mock.calls.filter((call) => call.length === 6).slice(-3)
    expect(resizedArcs[0][0]).toBeCloseTo(arcs[0][0] / 2)
    expect(resizedArcs[0][2]).toBeCloseTo(arcs[0][2] / 2)
    renderer.dispose()
  })

  it('shows zero labels without arcs, hides invalid deviations, and clears on toggle and pose loss', () => {
    const s = setup()
    s.size.width = 640
    s.size.height = 480
    const renderer = s.create()
    const points = postureLandmarks()
    points[11] = landmark(0.25, 0.25)
    points[12] = landmark(0.75, 0.25)
    points[23] = landmark(0.25, 0.75)
    points[24] = landmark(0.75, 0.75)
    renderer.setDeviationLinesVisible(true)
    renderer.render(points)
    expect(s.context.fillText.mock.calls.map(([text]) => text)).toEqual([
      'Shoulder alignment tilt 0.0°', 'Hip alignment tilt 0.0°', 'Trunk inclination 0.0°',
    ])
    expect(s.context.arc.mock.calls.filter((call) => call.length === 6)).toHaveLength(0)

    s.context.fillText.mockClear()
    s.context.lineTo.mockClear()
    const invalid = points.slice()
    invalid[23] = landmark(0.25, 0.75, 0.69)
    renderer.render(invalid)
    expect(s.context.fillText.mock.calls.map(([text]) => text)).toEqual(['Shoulder alignment tilt 0.0°'])
    expect(s.context.lineTo.mock.calls[0]).toEqual([640, 120])
    expect(s.context.lineTo.mock.calls).not.toContainEqual([320, 480])

    renderer.setReferenceLinesVisible(true)
    s.context.fillText.mockClear()
    s.context.setLineDash.mockClear()
    renderer.setDeviationLinesVisible(false)
    expect(s.context.fillText).not.toHaveBeenCalled()
    expect(s.context.setLineDash).toHaveBeenCalledOnce()

    renderer.render()
    s.context.setLineDash.mockClear()
    renderer.setDeviationLinesVisible(true)
    s.resize()
    expect(s.context.setLineDash).not.toHaveBeenCalled()
    expect(s.context.fillText).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it('toggles video-clipped references immediately and draws them behind solid skeleton strokes', () => {
    const s = setup()
    const renderer = s.create()
    renderer.render(postureLandmarks())
    expect(s.context.setLineDash).not.toHaveBeenCalled()
    s.context.moveTo.mockClear()
    s.context.lineTo.mockClear()
    s.context.stroke.mockClear()
    s.context.restore.mockClear()
    s.context.clip.mockClear()

    renderer.setReferenceLinesVisible(true)
    expect(s.context.setLineDash).toHaveBeenCalledExactlyOnceWith([6, 4])
    expect(s.context.moveTo.mock.calls.slice(0, 3)).toEqual([[100, 0], [40, 146.25], [40, 112.5]])
    expect(s.context.lineTo.mock.calls.slice(0, 3)).toEqual([[100, 180], [280, 146.25], [280, 112.5]])
    expect(s.context.rect).toHaveBeenLastCalledWith(40, 0, 240, 180)
    const [guideStroke, skeletonStroke] = s.context.stroke.mock.invocationCallOrder
    expect(s.context.clip.mock.invocationCallOrder[0]).toBeLessThan(guideStroke)
    expect(s.context.restore.mock.invocationCallOrder[0]).toBeGreaterThan(guideStroke)
    expect(s.context.restore.mock.invocationCallOrder[0]).toBeLessThan(skeletonStroke)

    s.context.clearRect.mockClear()
    s.context.setLineDash.mockClear()
    renderer.setReferenceLinesVisible(false)
    expect(s.context.clearRect).toHaveBeenCalledOnce()
    expect(s.context.setLineDash).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it('updates anchors from each frame and evaluates shoulder and hip pairs independently', () => {
    const s = setup()
    const renderer = s.create()
    renderer.setReferenceLinesVisible(true)
    const points = postureLandmarks()
    points[23] = landmark(0.125, 0.75, 0.69)
    renderer.render(points)
    expect(s.context.lineTo.mock.calls[0]).toEqual([280, 112.5])

    s.context.lineTo.mockClear()
    points[23] = landmark(0.375, 0.5)
    points[11] = landmark(0.25, 1.01)
    renderer.render(points.slice())
    expect(s.context.lineTo.mock.calls.slice(0, 2)).toEqual([[130, 180], [280, 123.75]])
    expect(s.context.lineTo.mock.calls).not.toContainEqual([280, 112.5])
    renderer.dispose()
  })

  it('reprojects mirrored references on resize and DPR changes and cannot restore an emptied pose', () => {
    const s = setup()
    const renderer = s.create({ mirrored: true })
    renderer.setReferenceLinesVisible(true)
    renderer.render(postureLandmarks(), [available(90)], 'world')
    expect(s.context.lineTo.mock.calls[0]).toEqual([220, 180])
    s.context.lineTo.mockClear()

    s.size.height = 320
    s.resize()
    expect(s.context.rect).toHaveBeenLastCalledWith(0, 40, 320, 240)
    expect(s.context.lineTo.mock.calls.slice(0, 3)).toEqual([[240, 280], [320, 235], [320, 190]])
    s.context.lineTo.mockClear()
    s.browser.devicePixelRatio = 2
    s.queries[0].dispatchEvent(new Event('change'))
    expect(s.context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
    expect(s.context.lineTo.mock.calls[0]).toEqual([240, 280])

    s.video.dispatchEvent(new Event('emptied'))
    s.context.setLineDash.mockClear()
    renderer.setReferenceLinesVisible(false)
    renderer.setReferenceLinesVisible(true)
    s.resize()
    expect(s.context.setLineDash).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it.each([
    [23, 11, 13], [24, 12, 14], [11, 13, 15], [12, 14, 16], [23, 25, 27], [24, 26, 28],
  ].map((triplet, index) => [index, ...triplet] as const))(
    'draws the arc at measured joint %i using its two adjacent segments',
    (index, a, b, c) => {
      const s = setup()
      const renderer = s.create()
      const points: NormalizedLandmark[] = []
      const [from, vertex, to] = rays(0, 90)
      points[a] = from
      points[b] = vertex
      points[c] = to
      const measurements = Array.from({ length: 6 }, (_, i) => available(i === index ? 90 : 0))
      renderer.render(points, measurements, 'image')

      expect(s.context.arc.mock.calls.filter((call) => call.length === 6)).toEqual([
        [160, 90, 14.4, 0, Math.PI / 2, false],
      ])
      expect(s.context.fill.mock.invocationCallOrder[0]).toBeLessThan(s.context.arc.mock.invocationCallOrder[3])
      expect(s.context.stroke.mock.invocationCallOrder[1]).toBeLessThan(s.context.fillText.mock.invocationCallOrder[0])
      renderer.dispose()
    },
  )

  it.each([
    [0, 35, 35], [0, -120, -120], [170, -170, 20], [-170, 170, -20],
    [0, 180, 180], [0, -179.9, -179.9],
  ])('uses the shorter sweep from %i° to %i°', (start, end, sweep) => {
    const s = setup()
    const renderer = s.create()
    const points: NormalizedLandmark[] = []
    const [from, vertex, to] = rays(start, end)
    points[23] = from
    points[11] = vertex
    points[13] = to
    renderer.render(points, [available(Math.abs(sweep))], 'image')
    const [, , , startAngle, endAngle, counterclockwise] = s.context.arc.mock.calls[3]
    expect((endAngle - startAngle) * 180 / Math.PI).toBeCloseTo(sweep)
    expect(counterclockwise).toBe(sweep < 0)
    renderer.dispose()
  })

  it('scales and mirrors arcs in projected coordinates across resize and DPR changes', () => {
    const s = setup()
    const renderer = s.create({ mirrored: true })
    const points: NormalizedLandmark[] = []
    const [from, vertex, to] = rays(0, 90, 24)
    points[11] = { ...vertex, x: 0.25 }
    points[23] = { ...from, x: from.x - 0.25 }
    points[13] = { ...to, x: to.x - 0.25 }
    renderer.render(points, [available(90)], 'image')
    const [x, y, radius, start, end, ccw] = s.context.arc.mock.calls[3]
    expect([x, y, ccw]).toEqual([220, 90, true])
    expect(radius).toBeCloseTo(7.2)
    expect(end - start).toBeCloseTo(-Math.PI / 2)

    s.size.width = 160
    s.size.height = 90
    s.resize()
    expect(s.context.arc.mock.calls[7].slice(0, 2)).toEqual([110, 45])
    expect(s.context.arc.mock.calls[7][2]).toBeCloseTo(3.6)
    s.browser.devicePixelRatio = 2
    s.queries[0].dispatchEvent(new Event('change'))
    expect(s.context.arc.mock.calls[11]).toEqual(s.context.arc.mock.calls[7])
    expect(s.context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
    renderer.dispose()
  })

  it('clears arcs across modes, invalid results, degenerate geometry, and pose loss', () => {
    const s = setup()
    const renderer = s.create()
    const points: NormalizedLandmark[] = []
    const [from, vertex, to] = rays(0, 90)
    points[23] = from
    points[11] = vertex
    points[13] = to
    renderer.render(points, [available(90)], 'image')
    expect(s.context.arc.mock.calls.filter((call) => call.length === 6)).toHaveLength(1)
    s.context.arc.mockClear()
    renderer.clearAngles()
    s.resize()
    renderer.render(points, [available(90)], 'world')
    expect(s.context.fillText).toHaveBeenLastCalledWith('90.0°', expect.any(Number), expect.any(Number))

    renderer.render(points, [available(0)], 'image')
    expect(s.context.fillText).toHaveBeenLastCalledWith('0.0°', expect.any(Number), expect.any(Number))
    renderer.render(points, [{
      status: 'unavailable', reason: 'degenerate-vector', quality: { status: 'passed', minimumVisibility: 1 },
    }], 'image')
    const degenerate = points.slice()
    degenerate[13] = vertex
    renderer.render(degenerate, [available(90)], 'image')
    degenerate[13] = from
    renderer.render(degenerate, [available(90)], 'image')
    renderer.render()
    s.resize()
    expect(s.context.arc.mock.calls.filter((call) => call.length === 6)).toHaveLength(0)
    renderer.dispose()
  })

  it('draws six formatted labels beside the projected joint vertices after drawing the skeleton', () => {
    const s = setup()
    const renderer = s.create()
    const points = headAndShoulders()
    points[13] = landmark(0.25, 0.75)
    points[14] = landmark(0.875, 0.25)
    points[25] = landmark(0.25, 1)
    points[26] = landmark(0.875, 1)
    renderer.render(points, [0, 95.44, 82, 73, 120, 130].map(available))

    expect(s.context.fillText.mock.calls).toEqual([
      ['0.0°', 62, 74], ['95.4°', 260, 119],
      ['82.0°', 55, 119], ['73.0°', 260, 29],
      ['120.0°', 48, 164], ['130.0°', 260, 164],
    ])
    expect(s.context.fill.mock.invocationCallOrder[0]).toBeLessThan(s.context.fillText.mock.invocationCallOrder[0])
    renderer.dispose()
  })

  it('keeps nearby labels apart where possible, clamps at edges, and omits labels too large to fit', () => {
    const s = setup()
    const renderer = s.create({ mirrored: true })
    const points = headAndShoulders()
    points[11] = points[12] = landmark(0, 0)
    s.video.videoWidth = 1920
    s.video.videoHeight = 1080
    renderer.render(points, [available(90), available(80)])
    expect(s.context.fillRect.mock.calls).toEqual([[277, 0, 43, 20], [277, 26, 43, 20]])

    s.size.width = 80
    s.size.height = 45
    s.browser.devicePixelRatio = 2
    s.queries[0].dispatchEvent(new Event('change'))
    expect(s.context.fillRect.mock.calls.slice(-2)).toEqual([[37, 0, 43, 20], [37, 25, 43, 20]])
    expect(s.context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0)
    s.context.fillText.mockClear()
    s.size.width = 40
    s.resize()
    s.size.width = 80
    s.size.height = 19
    s.resize()
    expect(s.context.fillText).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it('replaces invalid measurements and clears cached labels without removing the skeleton', () => {
    const s = setup()
    const renderer = s.create()
    const points = headAndShoulders()
    renderer.render(points, [available(90), available(100)])
    s.context.fillText.mockClear()
    renderer.render(points, [{
      status: 'unavailable', reason: 'degenerate-vector', quality: { status: 'passed', minimumVisibility: 1 },
    }, available(0)])
    expect(s.context.fillText.mock.calls.map(([text]) => text)).toEqual(['0.0°'])

    s.context.fillText.mockClear()
    s.context.arc.mockClear()
    renderer.clearAngles()
    s.resize()
    expect(s.context.fillText).not.toHaveBeenCalled()
    expect(s.context.arc).toHaveBeenCalledTimes(8)

    renderer.render(points, [available(90)])
    s.context.fillText.mockClear()
    s.video.dispatchEvent(new Event('emptied'))
    s.resize()
    expect(s.context.fillText).not.toHaveBeenCalled()
    renderer.dispose()
  })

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
