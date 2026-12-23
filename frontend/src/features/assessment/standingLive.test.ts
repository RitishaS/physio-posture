import { describe, expect, it, vi } from 'vitest'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import { createStandingLive, liveSettings, standingAdapter, standingView } from './standingLive'

function fixture(): DetectedPose {
  const point = (x: number, y: number) => ({ x, y, z: 0, visibility: 1 })
  const landmarks = Array.from({ length: 33 }, () => point(.5, .5))
  for (const side of [0, 1]) {
    const x = side ? .7 : .3
    landmarks[7 + side] = point(x - .1, .1)
    landmarks[11 + side] = point(x - .1, .25)
    landmarks[23 + side] = point(x, .5)
    landmarks[25 + side] = point(x, .7)
    landmarks[27 + side] = point(x, .9)
    landmarks[31 + side] = point(x + (side ? .1 : -.1), .9)
  }
  return { landmarks, worldLandmarks: undefined }
}

function harness(id = 'posture-left') {
  let clock = 0
  const live = createStandingLive(liveSettings, () => clock)
  live.select(standingView(id))
  const pose = fixture()
  function sample(n = 1, width = 640, height = 480) {
    for (let i = 0; i < n; i++) {
      clock += 10
      live.begin(width, height)?.(pose, clock)
    }
  }
  return { live, pose, sample, advance: (ms = 10) => clock += ms, time: () => clock }
}

describe('Standing live adapter', () => {
  it.each(['valid', 'loss'])('blocks older and tied reacquisition and delayed %s callbacks after loss', kind => {
    const { live, sample, time, advance, pose } = harness('posture-anterior')
    const start = () => live.begin(640, 480)!
    sample(5)
    live.refresh()
    expect(live.snapshot().filter(v => v !== null)).toHaveLength(8)
    const late = start()
    const loss = start()
    loss(undefined, time())
    expect(live.snapshot()).toEqual([])
    expect(loss(pose, time())).toBeUndefined()
    for (const step of [-1, 1, 0, 0]) {
      advance(step)
      expect(start()(pose, time())).toBeUndefined()
    }
    advance()
    const fresh = start()(pose, time())!
    expect(fresh.observations).toHaveLength(8)
    expect(late(kind === 'valid' ? pose : undefined, time())).toBeUndefined()
    expect(fresh.isCurrent()).toBe(true)
    sample(3)
    live.refresh()
    expect(live.snapshot()).toEqual(Array(8).fill(null))
    sample()
    live.refresh()
    expect(live.snapshot().filter(v => v !== null)).toHaveLength(8)
  })

  it.each(['assessment', 'camera'])('extends repeated loss until a new %s boundary', kind => {
    const { live, time, advance, pose } = harness()
    for (let i = 0; i < 3; i++) {
      advance()
      live.begin(640, 480)!(undefined, time())
      expect(live.begin(640, 480)!(pose, time())).toBeUndefined()
    }
    if (kind === 'assessment') live.select('left-lateral')
    else live.invalidate()
    expect(live.begin(640, 480)!(pose, time())?.isCurrent()).toBe(true)
  })

  it.each([
    ['posture-anterior', 'anterior', 8],
    ['posture-posterior', 'posterior', 8],
    ['posture-left', 'left-lateral', 5],
    ['posture-right', 'right-lateral', 5],
  ] as const)('maps %s without duplicated physical channels', (id, view, count) => {
    expect(standingView(id)).toBe(view)
    const adapter = standingAdapter(view)
    const observations = adapter.measure({ width: 640, height: 480 }, fixture())
    expect(observations).toHaveLength(count)
    expect(new Set(observations.map(o => o.proxy + o.side)).size).toBe(count)
    for (const o of observations) {
      expect(o).toMatchObject({ view, unit: 'deg', projection: 'image-plane', validationStatus: 'unvalidated' })
      if (count === 5) expect(o.side).toBe(view.split('-')[0])
    }
    const { live, sample } = harness(id)
    sample(5)
    live.refresh()
    const values = live.snapshot()
    expect(values).toHaveLength(count)
    expect(values).not.toContain(null)
    expect(values).toContain(0)
    expect(values[adapter.rows.findIndex(r => r.proxy === 'hip-shoulder')]).toBeCloseTo(-28.0725, 3)
    if (count === 5) expect(values).toContain(90)
  })

  it.each(['cobra', 'chair', 'sitting-cervical-flexion', 'posture', 'posture-back', '', undefined])(
    'does not open a measurement session for %s', id => {
      const live = createStandingLive()
      live.select(standingView(id))
      expect(live.begin(640, 480)).toBeUndefined()
      expect(live.snapshot()).toEqual([])
    })

  it('uses the original intrinsic aspect ratio and never changes the input', () => {
    const pose = fixture()
    const copy = structuredClone(pose)
    const { measure } = standingAdapter('left-lateral')
    const trunk = (width: number) => measure({ width, height: 480 }, pose).find(o => o.proxy === 'hip-shoulder')!
    expect(trunk(480).value).toBeCloseTo(-21.8, 1)
    expect(trunk(640).value).toBeCloseTo(-28.07, 2)
    expect(pose).toEqual(copy)
  })
})

describe('Standing inference lifecycle', () => {
  it('publishes only a warmed median at refresh, suppresses identical snapshots and unsubscribes', () => {
    const { live, sample, pose } = harness()
    const render = vi.fn()
    const stop = live.subscribe(render)
    sample(4)
    live.refresh()
    expect(live.snapshot()).toEqual(Array(5).fill(null))
    pose.landmarks[11].x = .8
    sample()
    expect(render).toHaveBeenCalledTimes(1)
    live.refresh()
    expect(live.snapshot()).toContainEqual(expect.closeTo(-28.07, 2))
    live.refresh()
    expect(render).toHaveBeenCalledTimes(2)
    stop()
    live.invalidate()
    expect(render).toHaveBeenCalledTimes(2)
  })

  it('hides dependent measurements immediately without blanking the other leg', () => {
    const { live, sample, pose } = harness('posture-anterior')
    sample(5)
    live.refresh()
    pose.landmarks[27].visibility = 0
    sample()
    const rows = standingAdapter('anterior').rows
    expect(rows.filter((_, i) => live.snapshot()[i] === null).map(r => r.side)).toEqual(['left', 'left'])
    live.refresh()
    expect(live.snapshot().filter(v => v !== null)).toHaveLength(6)
  })

  it('reports Anterior hip and each knee failure from the checked frame while shoulders stay available', () => {
    const { live, sample, pose } = harness('posture-anterior')
    const close = live.subscribeDiagnostics(() => {})
    pose.landmarks[23].visibility = .69
    pose.landmarks[28].y = 1.01
    sample(5)
    live.refresh()

    const diagnostic = live.diagnosticSnapshot()!
    expect(diagnostic.measurements.map(({ frame, medianAvailable }) =>
      [frame.observationId, frame.side, frame.reason, medianAvailable])).toEqual([
      ['A05', 'bilateral', null, true],
      ['A10', 'bilateral', 'visibility-below-threshold', false],
      ['A11', 'left', 'visibility-below-threshold', false],
      ['A11', 'right', 'image-landmark-out-of-frame', false],
    ])
    expect(diagnostic.points).toEqual(expect.arrayContaining([
      { side: 'left', landmark: 'hip', x: .3, y: .5, visibility: .69 },
      { side: 'right', landmark: 'ankle', x: .7, y: 1.01, visibility: 1 },
    ]))

    pose.landmarks[23].visibility = .70
    pose.landmarks[28].y = .9
    sample(5)
    live.refresh()
    expect(live.diagnosticSnapshot()?.measurements.every(row => row.medianAvailable)).toBe(true)
    expect(live.diagnosticSnapshot()?.measurements.find(row =>
      row.frame.observationId === 'A10')?.frame.value).toBe(0)
    close()
    expect(live.diagnosticSnapshot()).toBeUndefined()
    sample()
    live.refresh()
    expect(live.diagnosticSnapshot()).toBeUndefined()
  })

  it('distinguishes passing Anterior frame checks from a rolling window with too few valid frames', () => {
    const { live, sample, pose, advance, time } = harness('posture-anterior')
    const close = live.subscribeDiagnostics(() => {})
    pose.landmarks[23].visibility = .1
    pose.landmarks[24].visibility = .1
    sample(4)
    pose.landmarks[23].visibility = .70
    pose.landmarks[24].visibility = .70
    sample()
    live.refresh()

    const rows = live.diagnosticSnapshot()!.measurements
    expect(rows[0].medianAvailable).toBe(true)
    for (const row of rows.slice(1)) {
      expect(row.frame.reason).toBeNull()
      expect(row.medianAvailable).toBe(false)
      expect(row.rolling).toMatchObject({
        reason: 'insufficient-valid-samples', validSampleCount: 1, totalSampleCount: 5,
      })
    }
    advance()
    live.begin(640, 480)!(undefined, time())
    expect(live.diagnosticSnapshot()).toBeUndefined()
    close()
  })

  it('requires five fresh samples after full loss and expires without any incoming frames', () => {
    const { live, sample, advance, time } = harness()
    sample(5)
    live.refresh()
    advance()
    live.begin(640, 480)!(undefined, time())
    expect(live.snapshot()).toEqual([])
    sample(4)
    live.refresh()
    expect(live.snapshot()).toEqual(Array(5).fill(null))
    sample()
    live.refresh()
    expect(live.snapshot()).toContain(90)
    advance(2001)
    live.refresh()
    expect(live.snapshot()).toEqual([])
  })

  it('drops duplicate, superseded, stale and nonmonotonic completions', () => {
    const { live, sample, advance, time, pose } = harness()
    sample(3)
    advance()
    const older = live.begin(640, 480)!
    advance()
    const current = live.begin(640, 480)!
    current(pose, time())
    older(undefined, time())
    current(undefined, time())
    live.begin(640, 480)!(pose, time())
    live.refresh()
    expect(live.snapshot()).toEqual(Array(5).fill(null))
    sample()
    live.refresh()
    expect(live.snapshot()).toContain(90)
    advance()
    const stale = live.begin(640, 480)!
    stale(pose, advance(2001))
    expect(live.snapshot()).toEqual([])
  })

  it('clears all eight readings on a new pose-loss frame with a tied timestamp', () => {
    const { live, sample, time } = harness('posture-anterior')
    sample(5)
    live.refresh()
    expect(live.snapshot().filter(v => v !== null)).toHaveLength(8)
    live.begin(640, 480)!(undefined, time())
    expect(live.snapshot()).toEqual([])
    sample(4)
    live.refresh()
    expect(live.snapshot()).toEqual(Array(8).fill(null))
    sample()
    live.refresh()
    expect(live.snapshot().filter(v => v !== null)).toHaveLength(8)
  })

  it('allows tied timestamps to withdraw only lost channels, never add or restore samples', () => {
    const { live, sample, time, pose } = harness()
    sample(4)
    live.begin(640, 480)!(pose, time())
    live.refresh()
    expect(live.snapshot()).toEqual(Array(5).fill(null))
    sample()
    live.refresh()
    const before = live.snapshot()
    const ankle = standingAdapter('left-lateral').rows.findIndex(r => r.proxy === 'knee-ankle-foot-index')
    expect(before[ankle]).toBe(90)
    pose.landmarks[31].visibility = 0
    live.begin(640, 480)!(pose, time())
    const masked = before.map((v, i) => i === ankle ? null : v)
    expect(live.snapshot()).toEqual(masked)
    pose.landmarks[31].visibility = 1
    live.begin(640, 480)!(pose, time())
    live.refresh()
    expect(live.snapshot()).toEqual(masked)
    sample()
    live.refresh()
    expect(live.snapshot()).toEqual(before)
  })

  it('ignores older, superseded and consumed loss callbacks after a newer accepted frame', () => {
    const { live, sample, advance, time, pose } = harness()
    sample(4)
    advance()
    const old = live.begin(640, 480)!
    advance()
    const latest = live.begin(640, 480)!
    latest(pose, time())
    live.refresh()
    const populated = live.snapshot()
    expect(populated).toContain(90)
    old(undefined, time())
    latest(undefined, time())
    advance(-1)
    live.begin(640, 480)!(undefined, time())
    expect(live.snapshot()).toBe(populated)
  })

  it.each(['valid', 'loss'])('rejects delayed %s from the original anterior session after A to B to A', kind => {
    const { live, sample, time, pose } = harness('posture-anterior')
    const original = live.begin(640, 480)!
    live.select('posterior')
    sample(5)
    live.select('anterior')
    // Distinct values make even one extra high sample shift the shoulder median.
    for (const y of [.15, .2, .25, .3, .35]) {
      pose.landmarks[11].y = y
      sample()
    }
    live.refresh()
    const replacement = live.snapshot()
    expect(replacement.filter(v => v !== null)).toHaveLength(8)
    const different = fixture()
    different.landmarks[11].y = .1
    expect(original(kind === 'valid' ? different : undefined, time())).toBeUndefined()
    live.refresh()
    expect(live.snapshot()).toBe(replacement)
  })

  it('rejects callbacks across view changes, repeated steps and teardown', () => {
    const { live, sample, pose, time, advance } = harness()
    for (const next of ['anterior', 'left-lateral', 'left-lateral', undefined] as const) {
      sample(5)
      live.refresh()
      expect(live.snapshot().length).toBeGreaterThan(0)
      advance()
      const late = live.begin(640, 480)!
      live.select(next)
      late(pose, time())
      live.refresh()
      expect(live.snapshot()).toEqual([])
    }
    expect(live.begin(640, 480)).toBeUndefined()
  })

  it('invalidates captured work even if a new session uses identical dimensions and view', () => {
    const { live, sample, pose, time } = harness()
    const late = live.begin(640, 480)!
    live.invalidate()
    sample(4)
    late(pose, time())
    live.refresh()
    expect(live.snapshot()).toEqual(Array(5).fill(null))
    sample()
    live.refresh()
    expect(live.snapshot()).toContain(90)
  })

  it('clears immediately on resolution changes and invalid dimensions', () => {
    const { live, sample } = harness()
    sample(5)
    live.refresh()
    sample(1, 480)
    expect(live.snapshot()).toEqual([])
    sample(4, 480)
    live.refresh()
    expect(live.snapshot()).toContainEqual(expect.closeTo(-21.8, 1))
    expect(live.begin(0, 480)).toBeUndefined()
    expect(live.snapshot()).toEqual([])
  })

  it('returns warm-up geometry and the current angle independently of a different median', () => {
    const { live, sample, advance, time, pose } = harness()
    const next = () => {
      advance()
      return live.begin(640, 480)!(pose, time())!
    }
    const first = next()
    expect(first.observations.find(o => o.proxy === 'hip-shoulder')?.value).toBeCloseTo(-28.07, 2)
    live.refresh()
    expect(live.snapshot()).toEqual(Array(5).fill(null))
    sample(4)
    pose.landmarks[11].x = .4
    const fresh = next()
    expect(first.isCurrent()).toBe(false)
    expect(fresh.isCurrent()).toBe(true)
    expect(fresh.observations.find(o => o.proxy === 'hip-shoulder')?.value).toBeCloseTo(28.07, 2)
    live.refresh()
    expect(live.snapshot()).toContainEqual(expect.closeTo(-28.07, 2))
  })

  it('withdraws tied channel failures from drawing until a strictly newer valid frame', () => {
    const { live, sample, time, pose, advance } = harness()
    sample()
    const ankle = () => live.begin(640, 480)!(pose, time())?.observations.some(o =>
      o.proxy === 'knee-ankle-foot-index' && o.availability === 'available')
    pose.landmarks[31].visibility = 0
    expect(ankle()).toBe(false)
    pose.landmarks[31].visibility = 1
    expect(ankle()).toBe(false)
    advance()
    expect(ankle()).toBe(true)
  })

  it('expires cached geometry on redraw and notifies even before the first median publication', () => {
    const { live, pose, time, advance } = harness()
    const clear = vi.fn()
    const detach = live.onInvalidate(clear)
    const warm = live.begin(640, 480)!(pose, time())!
    clear.mockClear()
    advance(2001)
    expect(warm.isCurrent()).toBe(false)
    live.refresh()
    expect(clear).toHaveBeenCalledOnce()
    const current = live.begin(640, 480)!(pose, time())!
    clear.mockClear()
    live.begin(640, 480)!(undefined, time())
    expect(current.isCurrent()).toBe(false)
    expect(clear).toHaveBeenCalledOnce()
    detach()
    live.invalidate()
    expect(clear).toHaveBeenCalledOnce()
  })
})

describe('final hold window', () => {
  it.each(['anterior', 'posterior', 'left', 'right'])('freezes %s before delayed timers and callbacks', id => {
    const { live, sample, advance, time } = harness('posture-' + id)
    sample(9)
    live.startHold(time(), 1090, 'execution', 3, 1)
    sample(5)
    advance()
    const pending = live.begin(640, 480)!
    advance(4000)
    pending(undefined, time())
    sample()
    live.refresh()
    const result = live.freeze()!
    expect(result.measurements).toHaveLength(['left', 'right'].includes(id) ? 5 : 8)
    expect(result.measurements.every(row => row.quality.valid_samples === 5 && row.value !== null)).toBe(true)
    expect(result.measurements[0].quality).toMatchObject({ sample_span_ms: 40, last_sample_age_ms: 950 })
    live.invalidate()
    expect(live.freeze()).toBe(result)
  })

  it('withdraws one lost channel and clears all channels on complete loss', () => {
    const { live, sample, pose, time, advance } = harness()
    live.startHold(0, 60, 'execution', 1, 0)
    sample(5)
    pose.landmarks[31].visibility = 0
    sample()
    expect(live.freeze()!.measurements.filter(row => row.unavailable_reason === 'channel-withdrawn')).toHaveLength(1)
    live.startHold(time(), 130, 'execution', 1, 1)
    sample(6)
    advance()
    live.begin(640, 480)?.(undefined, time())
    expect(live.freeze()!.measurements.every(row => row.value === null && row.unavailable_reason === 'pose-lost')).toBe(true)
  })

  it('starts fresh after pause, resume and invalidation', () => {
    const { live, sample, time } = harness()
    live.startHold(0, 500, 'execution', 1, 0)
    sample(7)
    live.invalidate()
    live.startHold(time(), 110, 'execution', 1, 0)
    sample(4)
    expect(live.freeze()!.measurements[0]).toMatchObject({ value: null, unavailable_reason: 'insufficient-valid-samples' })
  })
})

it('rejects countdown callbacks and samples that expire before completion', () => {
  const { live, sample, advance, time, pose } = harness()
  const old = live.begin(640, 480)!
  live.startHold(0, 2051, 'execution', 2, 0)
  expect(old(pose, time())).toBeUndefined()
  sample(5)
  advance(2001)
  expect(live.freeze()!.measurements.every(row => row.value === null && row.quality.total_samples === 0)).toBe(true)
})

it('keeps the last qualified median when inference completes one tick late', () => {
  const { live, sample, advance, time } = harness()
  live.startHold(0, 100, 'execution', 1, 0)
  sample(5)
  advance(40)
  const late = live.begin(640, 480)!
  advance(11)
  expect(late(undefined, time())).toBeUndefined()
  live.invalidate()
  const row = live.freeze()!.measurements[0]
  expect(row.quality).toMatchObject({ total_samples: 5, last_sample_age_ms: 50 })
  expect(row.availability).toBe('available')
})

it('counts the 99.99 ms frame even if measurement finishes at 100.01 ms', () => {
  let clock = 0
  const live = createStandingLive(liveSettings, () => clock)
  live.select('anterior')
  const account = vi.fn()
  live.startHold(0, 100, 'execution', 1, 0, account)
  const pose = fixture()
  for (clock of [10, 20, 30, 40]) live.begin(640, 480)!(pose, clock)
  clock = 99.99
  const complete = live.begin(640, 480)!
  const crossing = {
    ...pose,
    get landmarks() {
      clock = 100.01
      return pose.landmarks
    },
  }
  complete(crossing, 99.99)
  expect(clock).toBe(100.01)
  expect(account).toHaveBeenCalledTimes(5)
  expect(live.begin(640, 480)).toBeUndefined()
  const frozen = live.freeze()!
  expect(frozen.measurements.every(row => row.quality.total_samples === account.mock.calls.length)).toBe(true)
  expect(frozen.measurements[0].availability).toBe('available')
  const original = JSON.stringify(frozen)
  live.invalidate()
  expect(JSON.stringify(live.freeze())).toBe(original)
})

it('accounts only the eligible generation and rejects late delivery, duplicate samples and countdown callbacks', () => {
  const { live, pose, advance, time } = harness()
  const account = vi.fn()
  const countdown = live.begin(640, 480)!
  live.startHold(0, 100, 'execution', 1, 0, account)
  countdown(pose, 0)
  const paused = live.begin(640, 480)!
  live.cancelHold()
  live.startHold(0, 100, 'execution', 1, 0, account)
  paused(pose, 0)
  advance(10)
  live.begin(640, 480)!(pose, time())
  live.begin(640, 480)!(pose, time())
  advance(10)
  live.begin(640, 480)!(undefined, time())
  advance(79.99)
  const late = live.begin(640, 480)!
  advance(.02)
  late(pose, 99.99)
  expect(account.mock.calls.map(call => call[0])).toEqual([pose, undefined])
  expect(live.freeze()!.measurements.every(row => row.unavailable_reason === 'pose-lost')).toBe(true)
})
