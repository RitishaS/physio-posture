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

describe('Skeleton renderer', () => {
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

    renderer.setVisualization('standing', 'front')
    expect(s.context.fillText.mock.calls.map(([text]) => text)).toEqual([
      expect.stringMatching(/^Shoulder alignment tilt/),
      expect.stringMatching(/^Hip alignment tilt/),
      expect.stringMatching(/^Trunk inclination/),
    ])

    s.context.fillText.mockClear()
    s.context.arc.mockClear()
    s.context.lineTo.mockClear()
    renderer.setVisualization('sitting', 'left_side')
    expect(s.context.fillText.mock.calls.map(([text]) => text)).toEqual([
      '55.0°', expect.stringMatching(/^Trunk inclination/),
    ])
    expect(s.context.lineTo.mock.calls[0]).toEqual([mirrored ? 500 : 180, 480])
    expect(s.context.lineTo.mock.calls.some(([x]) => x === 660)).toBe(false)
    const arcs = s.context.arc.mock.calls.filter((call) => call.length === 6)
    expect(arcs).toHaveLength(2)
    expect(arcs[1][0]).toBeCloseTo(mirrored ? 532 : 148)
    expect(arcs[1][1]).toBeCloseTo(393.6)

    s.context.fillText.mockClear()
    renderer.setVisualization('sitting', 'right_side')
    expect(s.context.fillText.mock.calls.map(([text]) => text)).toEqual([
      '66.0°', expect.stringMatching(/^Trunk inclination/),
    ])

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
