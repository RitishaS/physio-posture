import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { bridgeChannels, measureBridge, type BridgeSide } from '../../../../shared/pose/bridgeMeasurements'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import { channelKey } from '../../../../shared/pose/standingVisualization'
import BridgeMeasurementPanel from './BridgeMeasurementPanel'
import AssessmentExecutionResults from './AssessmentExecutionResults'
import { createBridgeLive } from './bridgeLive'
import { initialExecutionResults, savedBridgeReadings } from './executionState'

const size = { width: 1000, height: 500 }
const point = (x: number, y: number, visibility = 1) => ({ x, y, z: 0, visibility })

function pose(side: BridgeSide = 'left', mirrored = false): DetectedPose {
  const landmarks = Array.from({ length: 33 }, () => point(.5, .5, 0))
  const indices = side === 'left' ? [11, 23, 25, 27, 29, 31] : [12, 24, 26, 28, 30, 32]
  // In pixels the trunk and thigh each rise 100 over 200. The shank is vertical.
  const points = [[.2, .8], [.4, .6], [.6, .4], [.6, .8], [.6, .9], [.7, .8]]
  points.forEach(([x, y], i) => { landmarks[indices[i]] = point(mirrored ? 1 - x : x, y) })
  return { landmarks, worldLandmarks: undefined }
}

describe('Bridge geometry', () => {
  it.each(['left', 'right'] as const)('uses the %s side and intrinsic pixels in both screen orientations', side => {
    for (const mirrored of [false, true]) {
      const { landmarks } = pose(side, mirrored)
      const { observations, drawings } = measureBridge(size, landmarks, side)
      expect(observations.map(row => row.observationId)).toEqual(['trunk', 'trunk_thigh', 'knee', 'shank', 'ankle'])
      for (const [i, expected] of [26.565051, 0, 116.565051, 0, 90].entries()) {
        expect(observations[i]).toMatchObject({ side, availability: 'available', validationStatus: 'unvalidated' })
        expect(observations[i].value).toBeCloseTo(expected)
        expect(drawings[i].degrees).toBe(observations[i].value)
      }
      expect(drawings.map(row => row.reference)).toEqual(['horizontal', 'continuation', 'continuation', 'vertical', 'included'])
      expect(drawings.map(row => row.key)).toEqual(bridgeChannels(side).map(({ key }) => channelKey(key)))
      expect(measureBridge(size, landmarks, side === 'left' ? 'right' : 'left').drawings).toHaveLength(0)
    }
  })

  it('preserves the sign of hip elevation and knee displacement toward the head or feet', () => {
    for (const mirrored of [false, true]) {
      const { landmarks } = pose('left', mirrored)
      landmarks[23].y = 1
      landmarks[27].x = .5
      const { observations } = measureBridge(size, landmarks, 'left')
      expect(observations[0].value).toBeCloseTo(-26.565051)
      expect(observations[3].value).toBeCloseTo(26.565051)
      landmarks[27].x = mirrored ? .3 : .7
      expect(measureBridge(size, landmarks, 'left').observations[3].value).toBeCloseTo(-26.565051)
      landmarks[27].x = landmarks[11].x
      landmarks[27].y = .9
      expect(measureBridge(size, landmarks, 'left').observations[3].reason).toBe('ambiguous-direction')
    }
  })

  it('uses zero for a straight knee and rejects a knee below the ankle for shank inclination', () => {
    const { landmarks } = pose()
    landmarks[27] = point(.8, .2)
    const { observations } = measureBridge(size, landmarks, 'left')
    expect(observations[2].value).toBeCloseTo(0)
    expect(observations[3].reason).toBe('knee-not-above-ankle')
  })

  it('checks visibility, bounds, finite coordinates and coincident points per measurement', () => {
    const { landmarks } = pose()
    landmarks[11].visibility = .69
    landmarks[25].visibility = .70
    delete landmarks[31]
    const { observations, drawings } = measureBridge(size, landmarks, 'left')
    expect(observations.map(row => row.reason)).toEqual([
      'visibility-below-threshold', 'visibility-below-threshold', null,
      'visibility-below-threshold', 'missing-image-landmark',
    ])
    expect(drawings.map(row => row.label)).toEqual(['L Knee'])
    landmarks[11].visibility = .70
    landmarks[23] = landmarks[11]
    expect(measureBridge(size, landmarks, 'left').observations[0].reason).toBe('degenerate-vector')
    landmarks[23] = point(.4, NaN)
    expect(measureBridge(size, landmarks, 'left').observations[1].reason).toBe('non-finite-image-coordinate')
    landmarks[23] = point(.4, .6)
    landmarks[27].x = 1.1
    expect(measureBridge(size, landmarks, 'left').observations[2].reason).toBe('image-landmark-out-of-frame')
    expect(measureBridge({ width: 0, height: 500 }, landmarks, 'left').drawings).toHaveLength(0)
  })

  it('isolates missing foot landmarks to the exploratory angle', () => {
    const { landmarks } = pose()
    delete landmarks[29]
    const result = measureBridge(size, landmarks, 'left')
    expect(result.footInclination).toBeNull()
    expect(result.observations[4].value).toBeNull()
    expect(result.drawings).toHaveLength(4)
  })
})

function session() {
  let time = 0
  const live = createBridgeLive(() => time)
  function frame(at: number, detected: DetectedPose | undefined = pose()) {
    time = at
    return live.begin(size.width, size.height)?.(detected, time)
  }
  return { live, frame, setTime: (at: number) => { time = at } }
}

describe('Bridge hold', () => {
  it('requires a selected side and five fresh samples in the two-second window', () => {
    const { live, frame, setTime } = session()
    expect(frame(0)).toBeUndefined()
    live.select('left')
    for (let i = 1; i <= 5; i++) frame(i)
    expect(live.snapshot().rows[0].median).toBeCloseTo(26.565051)
    live.startHold(4000)
    for (const [i, height] of [.6, .7, .6, .5, .7].entries()) {
      const detected = pose()
      detected.landmarks[23].y = height
      frame(100 + i * 100, detected)
    }
    expect(live.snapshot().rows[0].median).toBeCloseTo(26.565051)
    setTime(2100)
    live.refresh()
    expect(live.snapshot().rows[0].samples).toBe(5)
    setTime(2101)
    live.refresh()
    expect(live.snapshot().rows[0]).toMatchObject({ samples: 4, median: null })
    setTime(2501)
    live.refresh()
    expect(live.snapshot().rows).toHaveLength(0)
  })

  it('freezes a qualified hold, discards pending frames and starts a fresh window on resume', () => {
    const { live, frame, setTime } = session()
    live.select('left')
    live.startHold(1000)
    for (let i = 1; i <= 5; i++) frame(i)
    setTime(10)
    const late = live.begin(1000, 500)!
    const saved = live.freeze()!
    expect(saved.side).toBe('left')
    expect(Object.keys(saved.medians)).toEqual(['trunk', 'trunk_thigh', 'knee', 'shank'])
    expect(live.snapshot().retained).toEqual(saved)
    expect(frame(20)).toBeUndefined()
    live.select()
    live.select('left')
    live.startHold(2000)
    expect(late(pose(), 20)).toBeUndefined()
    const changed = pose()
    changed.landmarks[23].y = .8
    for (let i = 1; i <= 4; i++) frame(20 + i, changed)
    expect(live.snapshot().rows[0]).toMatchObject({ samples: 4, median: null })
    expect(live.snapshot().retained).toEqual(saved)
    frame(25, changed)
    expect(live.freeze()?.medians.trunk).toBe(0)
    live.resetHold()
    expect(live.snapshot().retained).toBeUndefined()
  })

  it('clears the overlay on loss and preserves only the last qualified result for that side', () => {
    const { live, frame, setTime } = session()
    live.select('left')
    live.startHold(1000)
    for (let i = 1; i <= 4; i++) frame(i)
    const drawing = frame(5)!
    setTime(6)
    live.begin(1000, 500)!(undefined, 6)
    expect(drawing.isCurrent()).toBe(false)
    expect(live.snapshot().rows).toHaveLength(0)
    expect(live.freeze()?.medians.knee).toBeCloseTo(116.565051)
    live.select('right')
    expect(live.snapshot().retained).toBeUndefined()
    expect(frame(7, pose('right'))?.drawings[0].label).toBe('R Trunk')
  })

  it('flags a landmark jump and tracks changes in foot orientation separately from the saved angles', () => {
    const { live, frame } = session()
    live.select('left')
    live.startHold(1000)
    frame(1)
    const changed = pose()
    changed.landmarks[31].y = .9
    frame(2, changed)
    expect(live.snapshot().footChange).toBeCloseTo(-26.565051)
    changed.landmarks[23].x = .1
    expect(frame(3, changed)).toBeUndefined()
    expect(live.snapshot().issue).toContain('shifted abruptly')
    expect(live.snapshot().rows).toHaveLength(0)
    frame(4)
    expect(live.snapshot().rows[0].samples).toBe(1)
    expect(live.snapshot().footChange).toBe(0)
  })

  it('rejects duplicate, late and out-of-order frames and resets on camera resizing', () => {
    const { live, frame, setTime } = session()
    live.select('left')
    live.startHold(100)
    frame(1)
    expect(frame(1)).toBeUndefined()
    expect(frame(0)).toBeUndefined()
    setTime(2)
    const late = live.begin(1000, 500)!
    live.begin(500, 500)!(pose(), 2)
    expect(late(pose(), 3)).toBeUndefined()
    expect(live.snapshot().rows[0].samples).toBe(1)
    setTime(99)
    expect(live.begin(500, 500)!(pose(), 101)).toBeUndefined()
    expect(frame(101)).toBeUndefined()
    expect(live.freeze()).toBeUndefined()
  })

  it('labels live and saved readings and excludes the exploratory ankle from Review', () => {
    const { live, frame } = session()
    live.select('right')
    live.startHold(1000)
    const detected = pose('right')
    delete detected.landmarks[28]
    for (let i = 1; i <= 5; i++) frame(i, detected)
    const panel = () => renderToStaticMarkup(createElement(BridgeMeasurementPanel, {
      live, side: 'right', selected: [], onSelect: () => {}, disabled: false,
    }))
    expect(panel()).toContain('Unvalidated 2D measurements')
    expect(panel()).toContain('exploratory, live only')
    const saved = live.freeze()!
    expect(panel()).toContain('Last valid reading')
    const review = savedBridgeReadings(saved)
    expect(review.map(row => row.value)).toEqual(['26.6°', '0.0°', 'Not Recorded', 'Not Recorded'])
    expect(review.every(row => row.details === 'right side · Rolling median · Unvalidated 2D measurement')).toBe(true)
    const steps = [{ assessment_id: 'bridge', sequence: 1, duration_seconds: 1, flexibility_type: null }]
    const result = initialExecutionResults(steps)[0]
    const html = renderToStaticMarkup(createElement(AssessmentExecutionResults, {
      execution: {
        id: 'execution', patient_id: 'patient', category: 'static-posture', config_revision: 1, revision: 1,
        steps, status: 'completed', finalized: true, reviewed_by: 'clinician', created_at: '', updated_at: '',
        results: [{ ...result, status: 'completed', elapsed_seconds: 1, detected_samples: 5,
          unavailable_reason: 'protocol-unapproved', bridge_measurements: saved }],
      },
      onSaved: () => {}, reload: () => {},
    }))
    expect(html).toContain('Unvalidated 2D measurements')
    expect(html).toContain('26.6°')
    expect(html).toContain('right side')
    expect(html).not.toContain('Ankle')
  })
})
