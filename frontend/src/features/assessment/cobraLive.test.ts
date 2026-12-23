import { describe, expect, it } from 'vitest'
import { measureCobra, type CobraSide } from '../../../../shared/pose/cobraMeasurements'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import { createCobraLive } from './cobraLive'

const point = (x: number, y: number, visibility = 1) => ({ x, y, z: 0, visibility })
const square = { width: 480, height: 480 }
const positions = [[.2, .25], [.2, .5], [.35, .5], [.45, .5], [.7, .5], [.7, .75], [.85, .75]] as const
const indices = { left: [11, 13, 15, 23, 25, 27, 31], right: [12, 14, 16, 24, 26, 28, 32] }

function nearSidePose(side: CobraSide): DetectedPose {
  const landmarks = Array.from({ length: 33 }, () => point(.5, .5, 0))
  positions.forEach(([x, y], i) => {
    landmarks[indices[side][i]] = point(side === 'left' ? x : 1 - x, y)
  })
  return { landmarks, worldLandmarks: undefined }
}

describe('Cobra image-plane geometry', () => {
  it.each(['left', 'right'] as const)('measures and annotates all six angles using only the %s side', side => {
    const { landmarks } = nearSidePose(side)
    const { observations, drawings } = measureCobra(square, landmarks, side)
    expect(observations.map(({ observationId }) => observationId)).toEqual(['elbow', 'shoulder', 'hip', 'knee', 'ankle', 'trunk'])
    for (const [i, expected] of [90, 45, 135, 90, 90, 45].entries()) {
      expect(observations[i]).toMatchObject({
        side, availability: 'available', projection: 'image-plane', validationStatus: 'unvalidated', unit: 'deg',
      })
      expect(observations[i].value).toBeCloseTo(expected)
      expect(drawings[i].degrees).toBe(observations[i].value)
    }
    const [shoulder, elbow, , hip] = indices[side].map(index => landmarks[index])
    expect(drawings[0]).toMatchObject({ reference: 'included', vertex: coordinates(elbow), proximal: coordinates(shoulder) })
    expect(drawings[5]).toMatchObject({ reference: 'horizontal', vertex: coordinates(hip), end: coordinates(shoulder) })
    const farSide = side === 'left' ? 'right' : 'left'
    expect(measureCobra(square, landmarks, farSide).drawings).toEqual([])
  })

  it('uses intrinsic pixel scaling and handles straight and coincident rays', () => {
    const { landmarks } = nearSidePose('left')
    const readings = measureCobra({ width: 960, height: 480 }, landmarks, 'left').observations
    expect(readings[1].value).toBeCloseTo(63.43495)
    expect(readings[2].value).toBeCloseTo(153.43495)
    expect(readings[5].value).toBeCloseTo(26.56505)
    landmarks[15] = point(.2, .75)
    expect(measureCobra(square, landmarks, 'left').observations[0].value).toBe(180)
    landmarks[15] = point(.2, .35)
    expect(measureCobra(square, landmarks, 'left').observations[0].value).toBe(0)
    landmarks[15] = landmarks[13]
    expect(measureCobra(square, landmarks, 'left').observations[0]).toMatchObject({ reason: 'degenerate-vector' })
    landmarks[23] = landmarks[11]
    expect(measureCobra(square, landmarks, 'left').observations[5]).toMatchObject({ reason: 'degenerate-vector' })
  })

  it('checks visibility, missing points and image bounds per channel', () => {
    const { landmarks } = nearSidePose('left')
    landmarks[13].visibility = .69
    delete landmarks[31]
    landmarks[25].x = 1.01
    const { observations, drawings } = measureCobra(square, landmarks, 'left')
    expect(observations.map(({ reason }) => reason)).toEqual([
      'visibility-below-threshold', 'visibility-below-threshold', 'image-landmark-out-of-frame',
      'image-landmark-out-of-frame', 'missing-image-landmark', null,
    ])
    expect(drawings.map(({ label }) => label)).toEqual(['L Trunk'])
    landmarks[13].visibility = .70
    expect(measureCobra(square, landmarks, 'left').observations[0].availability).toBe('available')
    expect(measureCobra({ width: 0, height: 480 }, landmarks, 'left').observations.every(
      ({ reason }) => reason === 'invalid-image-dimensions')).toBe(true)
  })
})

function coordinates({ x, y }: { x: number; y: number }) {
  return { x, y }
}

describe('Cobra rolling readings', () => {
  it('requires five valid distinct samples and expires samples outside the inclusive two-second window', () => {
    let time = 0
    const live = createCobraLive(() => time)
    const medians = () => live.snapshot().channels.map(row => row.median)
    const pose = nearSidePose('left')
    expect(live.begin(480, 480)).toBeUndefined()
    live.select('left')
    function push(wrist = point(.35, .5)) {
      pose.landmarks[15] = wrist
      return live.begin(480, 480)!(pose, time)
    }
    for (const [i, wrist] of [point(.35, .5), point(.35, .35), point(.35, .65), point(.2, .75)].entries()) {
      time = i * 350
      push(wrist)
    }
    push() // Same timestamp as the preceding inference.
    time = 1400
    push(point(.35, .5, .69))
    live.refresh()
    expect(medians()[0]).toBeNull()
    expect(live.snapshot().channels[0]).toMatchObject({ current: null, issue: 'visibility-below-threshold' })
    expect(medians()[1]).toBeCloseTo(45)
    time = 1750
    push()
    live.refresh()
    expect(medians()[0]).toBeCloseTo(90)
    time = 2000
    live.refresh()
    expect(medians()[0]).toBeCloseTo(90)
    time = 2001
    live.refresh()
    expect(medians()[0]).toBeNull()
    expect(live.snapshot().channels[0]).toMatchObject({ validSamples: 4, issue: null })
    expect(live.snapshot().channels[0].current).toBeCloseTo(90)
  })

  it('withdraws readings on visibility loss and clears samples and callbacks across side changes and pose loss', () => {
    let time = 0
    const live = createCobraLive(() => time)
    const medians = () => live.snapshot().channels.map(row => row.median)
    const left = nearSidePose('left')
    const right = nearSidePose('right')
    live.select('left')
    const sample = (pose?: DetectedPose) => {
      time += 100
      return live.begin(480, 480)!(pose, time)
    }
    for (let i = 0; i < 5; i++) sample(left)
    live.refresh()
    expect(medians()).not.toContain(null)
    left.landmarks[15].visibility = 0
    expect(sample(left)?.drawings).toHaveLength(5)
    expect(live.snapshot().channels[0]).toMatchObject({ median: null, current: null, issue: 'visibility-below-threshold' })
    expect(medians()[5]).toBeCloseTo(45)
    const pending = live.begin(480, 480)!
    live.select('right')
    expect(pending(left, time)).toBeUndefined()
    expect(live.snapshot()).toEqual({ channels: [], frameIssue: 'waiting-for-frame' })
    for (let i = 0; i < 4; i++) sample(right)
    live.refresh()
    expect(medians()).toEqual(Array(6).fill(null))
    const frame = sample(right)!
    live.refresh()
    expect(medians()).not.toContain(null)
    sample()
    expect(frame.isCurrent()).toBe(false)
    expect(live.snapshot()).toEqual({ channels: [], frameIssue: 'no-person' })
    sample(right)
    live.refresh()
    expect(medians()).toEqual(Array(6).fill(null))
  })

  it('reports a current-frame value before five samples and explains why a newer frame has no angle', () => {
    let time = 100
    const live = createCobraLive(() => time)
    const pose = nearSidePose('left')
    live.select('left')
    const first = live.begin(480, 480)!(pose, time)
    expect(first?.drawings[0].degrees).toBeCloseTo(90)
    expect(live.snapshot().channels[0]).toMatchObject({ median: null, current: 90, validSamples: 1, issue: null })

    delete pose.landmarks[15]
    time += 100
    live.begin(480, 480)!(pose, time)
    expect(live.snapshot().channels[0]).toMatchObject({ median: null, current: null, issue: 'missing-image-landmark' })
    expect(live.snapshot().channels[1].current).toBeCloseTo(45)

    pose.landmarks[15] = point(.35, .5)
    time += 100
    live.begin(480, 480)!(pose, time)
    expect(live.snapshot().channels[0]).toMatchObject({ median: null, current: 90, validSamples: 2, issue: null })

    const slowFrame = live.begin(480, 480)!
    time += 2001
    expect(slowFrame(pose, time)).toBeUndefined()
    expect(live.snapshot()).toEqual({ channels: [], frameIssue: 'stale-frame' })
  })
})
