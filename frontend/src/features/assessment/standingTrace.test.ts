import { expect, it } from 'vitest'
import { standingViewGuide, traceStandingPose } from './standingTrace'

function pose() {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }))
  for (const [side, indices] of [[0.35, [7, 11, 23, 25, 27]], [0.65, [8, 12, 24, 26, 28]]] as const) {
    indices.forEach((index, i) => { points[index] = { x: side, y: 0.1 + i * 0.2, z: 0, visibility: 1 } })
  }
  return points
}

it('centers the posterior comparison on the midpoint of the ankles', () => {
  const trace = traceStandingPose(pose(), 'back', 640, 480)
  expect(trace?.points).toHaveLength(9)
  expect(trace?.segments).toHaveLength(8)
  expect(trace?.points[0].x).toBeCloseTo(100)
  expect(trace?.guide[0].y).toBeCloseTo(trace!.points[0].y)
  expect(trace?.guide[1]).toEqual({ x: 100, y: 265 })
})

it.each([['left', 12], ['right', 11]] as const)('uses the near-side chain for the %s view', (view, farShoulder) => {
  const points = pose()
  points[farShoulder].visibility = 0
  expect(traceStandingPose(points, 'back', 640, 480)).toBeUndefined()
  const trace = traceStandingPose(points, view, 640, 480)
  expect(trace?.points).toHaveLength(5)
  expect(trace?.segments).toHaveLength(4)
})

it('keeps a posterior trace when the ears are hidden', () => {
  const points = pose()
  points[7].visibility = 0
  points[8].visibility = 0
  const trace = traceStandingPose(points, 'back', 640, 480)
  expect(trace?.points).toHaveLength(8)
  expect(trace?.guide[0]).toEqual({ x: 100, y: 80 })
})

it('requires clear framing and never draws a segment through a missing landmark', () => {
  const points = pose()
  expect(traceStandingPose(points, 'left', 0, 480)).toBeUndefined()
  points[25].visibility = 0
  expect(traceStandingPose(points, 'left', 640, 480)?.segments).toHaveLength(2)
  points[27].y = 1.2
  expect(traceStandingPose(points, 'left', 640, 480)).toBeUndefined()
})

it('uses distinct reference layouts for posterior and profile views', () => {
  expect(standingViewGuide('back').segments).toHaveLength(8)
  expect(standingViewGuide('left').segments).toHaveLength(4)
  expect(standingViewGuide('right').points[0].x).toBeGreaterThan(standingViewGuide('left').points[0].x)
})
