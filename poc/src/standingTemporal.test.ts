import { describe, expect, it } from 'vitest'
import { measureStandingObservations, type StandingObservationResult, type StandingView } from '../../shared/standing/observations'
import {
  createStandingTemporalAggregator as create, type StandingObservationFrame, type StandingTemporalAggregator,
} from '../../shared/standing/temporal'

const config = { windowMs: 100, maxFrames: 10, minValidSamples: 1 }
const session = { sessionId: 'one', frameSize: { width: 640, height: 480 } }
const start = () => create(config, session)

function reading(value: number | null, id: 'A11' | 'A12' = 'A11'): StandingObservationResult {
  const key = {
    observationId: id, view: 'anterior', side: 'left', projection: 'image-plane', proxy: 'hip-knee-ankle',
    method: 'signed-joint-deviation', unit: 'deg', validationStatus: 'unvalidated',
  } as const
  return value === null
    ? { ...key, availability: 'unavailable', value: null, reason: 'missing-image-landmark' }
    : { ...key, availability: 'available', value, reason: null }
}

function frame(engine: StandingTemporalAggregator, time: number, ...observations: StandingObservationResult[]): StandingObservationFrame {
  return { ...session, generation: engine.generation, view: 'anterior', frameId: time, timestampMs: time, observations }
}

function left(engine: StandingTemporalAggregator, time: number) {
  return engine.snapshot(time).find(r => r.key.observationId === 'A11' && r.key.side === 'left')!
}

describe('temporal statistics', () => {
  it.each([
    { data: [0, 0, 0], median: 0, mad: 0 },
    { data: [-4, -4, -4], median: -4, mad: 0 },
    { data: [3, -3, 0], median: 0, mad: 3 },
    { data: [6, -4, 2, -2], median: 0, mad: 3 },
    { data: [2, 3, 2, 4, 1e200], median: 3, mad: 1 },
    { data: [Number.MAX_VALUE, Number.MAX_VALUE], median: Number.MAX_VALUE, mad: 0 },
    { data: [-Number.MAX_VALUE, Number.MAX_VALUE], median: 0, mad: Number.MAX_VALUE },
  ])('retains signed and unusual readings $data', ({ data, median, mad }) => {
    const engine = start()
    // Exercise extreme finite inputs on a linear channel without angular wrapping.
    data.forEach((value, i) => engine.addFrame(frame(engine, i, {
      ...reading(value), observationId: 'A04', side: 'bilateral', proxy: 'shoulder',
      method: 'signed-vertical-difference', unit: 'px',
    })))
    expect(engine.snapshot(data.length).find(r => r.key.observationId === 'A04')).toMatchObject({
      validationStatus: 'unvalidated', availability: 'available', reason: null,
      statistics: { median, medianAbsoluteDeviation: mad, minimum: Math.min(...data), maximum: Math.max(...data) },
      validSampleCount: data.length, totalSampleCount: data.length, validSampleProportion: 1,
      firstTimestampMs: 0, lastTimestampMs: data.length - 1,
    })
  })

  it('distinguishes empty, missing, insufficient and sufficient data without filling gaps', () => {
    const engine = create({ ...config, minValidSamples: 2 }, session)
    expect(left(engine, 0)).toMatchObject({
      statistics: null, validSampleProportion: null, firstTimestampMs: null, lastTimestampMs: null, reason: 'no-samples',
    })
    engine.addFrame(frame(engine, 0))
    ;[null, NaN, Infinity, -Infinity].forEach((n, i) => engine.addFrame(frame(engine, i + 1, reading(n))))
    expect(left(engine, 4)).toMatchObject({
      totalSampleCount: 5, validSampleCount: 0, validSampleProportion: 0, statistics: null, reason: 'no-valid-samples',
    })
    engine.addFrame(frame(engine, 5, reading(0)))
    expect(left(engine, 5)).toMatchObject({ statistics: null, reason: 'insufficient-valid-samples', validSampleCount: 1 })
    engine.addFrame(frame(engine, 6, reading(-4)))
    expect(left(engine, 6)).toMatchObject({ validSampleProportion: 2 / 7, statistics: { median: -2 } })
  })
})

describe('shared evidence and independent contexts', () => {
  it('counts one physical sample per side and frame even with duplicated or omitted aliases', () => {
    const engine = start()
    engine.addFrame(frame(engine, 0, reading(-1), reading(-1), reading(-1, 'A12')))
    engine.addFrame(frame(engine, 1, reading(0, 'A12')))
    engine.addFrame(frame(engine, 2, reading(null), reading(1, 'A12')))
    engine.addFrame(frame(engine, 3, reading(-2), reading(NaN, 'A12')))
    const results = engine.snapshot(3).filter(r => r.sharedObservationIds.includes('A12'))
    expect(results).toHaveLength(2)
    expect(left(engine, 3)).toMatchObject({
      sharedObservationIds: ['A11', 'A12'], totalSampleCount: 4, validSampleCount: 4, statistics: { median: -0.5 },
    })
    expect(results.find(r => r.key.side === 'right')?.reason).toBe('no-valid-samples')
  })

  it.each([false, true])('rejects conflicting aliases atomically, reversed=%s', reverse => {
    const engine = start()
    engine.addFrame(frame(engine, 0, reading(7)))
    const rows = [reading(2), reading(-2, 'A12')]
    expect(engine.addFrame(frame(engine, 500, ...reverse ? rows.reverse() : rows))).toEqual({
      accepted: false, reason: 'conflicting-observations',
    })
    expect(left(engine, 0).statistics?.median).toBe(7)
    expect(engine.addFrame(frame(engine, 1, reading(2))).accepted).toBe(true)
  })

  it('uses real S01.2 outputs for all views without mixing sides, units, methods or views', () => {
    const engine = start()
    const views: StandingView[] = ['anterior', 'posterior', 'left-lateral', 'right-lateral']
    const points = Array.from({ length: 33 }, (_, i) => ({ x: i / 40, y: i / 40, visibility: 1 }))
    views.forEach((view, i) => {
      const rows = measureStandingObservations(view, session.frameSize, points)
      expect(engine.addFrame({ ...frame(engine, i, ...rows), view }).accepted).toBe(true)
    })
    const results = engine.snapshot(4)
    expect(results).toHaveLength(29)
    for (const result of results) {
      expect(result).toMatchObject({ validSampleCount: 1, totalSampleCount: 1, validationStatus: 'unvalidated',
        firstTimestampMs: views.indexOf(result.key.view as StandingView) })
    }
    const lateral = results.filter(r => r.sharedObservationIds.includes('L11'))
    expect(lateral.map(r => r.key.side).sort()).toEqual(['left', 'right'])
    expect(results.find(r => r.key.observationId === 'A04')?.key.unit).toBe('px')
    expect(results.find(r => r.key.observationId === 'A05')?.key.unit).toBe('deg')
  })

  it.each([
    { side: 'bilateral' }, { view: 'posterior' }, { method: 'signed-horizontal-inclination' },
    { unit: 'px' }, { projection: 'world' }, { proxy: 'shoulder' }, { observationId: 'unknown' },
    { validationStatus: 'validated' },
  ])('rejects incompatible metadata %o', change => {
    const engine = start()
    const invalid = { ...reading(1), ...change } as StandingObservationResult
    expect(engine.addFrame(frame(engine, 0, reading(3), invalid))).toEqual({ accepted: false, reason: 'incompatible-observation' })
    expect(left(engine, 0).totalSampleCount).toBe(0)
  })
})

describe('directed half-turns from measured landmarks', () => {
  const view = 'left-lateral'
  const point = (x: number, y: number) => ({ x, y, visibility: 1 })

  // With a downward hip-to-knee segment, the knee turn and the ankle-to-knee
  // inclination have the same direction. Keep the trunk vertical throughout.
  function observe(width: number, height: number, dx: number, dy: number) {
    const pose = []
    pose[11] = point(0.5, 0.125)
    pose[23] = point(0.5, 0.25)
    pose[25] = point(0.5, 0.5)
    pose[27] = point(0.5 - dx / width, 0.5 - dy / height)
    return measureStandingObservations(view, { width, height }, pose)
  }

  it.each([[64, 64], [128, 64], [64, 256]])('rejects opposite oblique vectors at %i x %i in either order', (width, height) => {
    const frameSize = { width, height }
    for (const sign of [1, -1]) {
      const engine = create(config, { ...session, frameSize })
      const batches = [sign, -sign].map(s => observe(width, height, 10 * s, -16 * s))
      batches.forEach((rows, i) => {
        expect(engine.addFrame({ ...frame(engine, i, ...rows), view, frameSize }).accepted).toBe(true)
      })
      const ids = ['lower-leg-inclination', 'L10']
      for (const time of [1, 100]) {
        const snapshot = engine.snapshot(time).filter(r => r.key.view === view)
        expect(snapshot.find(r => r.key.proxy === 'hip-shoulder')?.statistics?.median).toBe(0)
        for (const id of ids) {
          expect(snapshot.find(r => r.key.observationId === id)).toMatchObject({
            availability: 'unavailable', reason: 'ambiguous-angular-span', statistics: null,
            validSampleCount: 2, totalSampleCount: 2, validSampleProportion: 1,
          })
        }
      }
      const recovered = engine.snapshot(101).filter(r => r.key.view === view)
      for (const id of ids) {
        const row = recovered.find(r => r.key.observationId === id)
        const last = batches[1].find(o => o.observationId === id)!.value
        expect(row).toMatchObject({ availability: 'available', validSampleCount: 1, totalSampleCount: 1,
          statistics: { minimum: last, maximum: last, median: last, medianAbsoluteDeviation: 0 } })
      }
    }
  })

  it('keeps smaller directed spans and full-range ankle and shoulder endpoints linear', () => {
    const engine = start()
    for (const [i, sign] of [1, -1].entries()) {
      const pose = []
      pose[11] = point(0.5, 0.5)
      pose[12] = point(0.5, 0.5 + sign * 0.25)
      pose[27] = point(0.5, 0.5)
      pose[25] = point(0.5 + sign * 0.1875, 0.25)
      pose[31] = point(0.5 + 0.1875, 0.5 - sign * 0.25)
      const front = measureStandingObservations('anterior', session.frameSize, pose)
      const side = measureStandingObservations(view, session.frameSize, pose)
      expect(engine.addFrame(frame(engine, 2 * i, ...front)).accepted).toBe(true)
      expect(engine.addFrame({ ...frame(engine, 2 * i + 1, ...side), view }).accepted).toBe(true)
    }
    const rows = engine.snapshot(3)
    const lateral = rows.filter(r => r.key.view === view)
    expect(lateral.find(r => r.key.proxy === 'ankle-knee')?.statistics)
      .toMatchObject({ minimum: -45, maximum: 45, median: 0 })
    expect(lateral.find(r => r.key.proxy === 'knee-ankle-foot-index')?.statistics)
      .toMatchObject({ minimum: expect.closeTo(0), maximum: expect.closeTo(180), median: expect.closeTo(90) })
    expect(rows.find(r => r.key.observationId === 'A05')?.statistics)
      .toMatchObject({ minimum: -90, maximum: 90, median: 0 })
  })

  // Vary the second ankle's y coordinate by binary64 steps just above 0.5.
  // Assert the measured spans themselves so rounding cannot hide a bad fixture.
  it.each([[7, 3], [8, 4], [11, 5]])('resolves the cutoff at coordinate step %i (%i ULPs below 180)', (steps, gap) => {
    const frameSize = { width: 64, height: 32 }
    const engine = create(config, { ...session, frameSize })
    const batches = [observe(64, 32, -16, 0), observe(64, 32, 16, -steps * 2 ** -48)]
    batches.forEach((rows, i) => {
      expect(engine.addFrame({ ...frame(engine, i, ...rows), view, frameSize }).accepted).toBe(true)
    })
    for (const id of ['lower-leg-inclination', 'L10']) {
      const [a, b] = batches.map(rows => rows.find(row => row.observationId === id)!.value!)
      expect(b - a).toBe(180 - gap * 2 ** -45)
      const row = engine.snapshot(1).find(r => r.key.view === view && r.key.observationId === id)!
      if (gap <= 4) expect(row.reason).toBe('ambiguous-angular-span')
      else expect(row.statistics).toMatchObject({ minimum: a, maximum: b, median: (a + b) / 2 })
    }
  })
})

describe('time, capacity and session isolation', () => {
  it('isolates an actual wrapping trunk segment from a stable same-side leg', () => {
    const engine = start()
    const view = 'right-lateral'
    const point = (x: number, y: number) => ({ x, y, visibility: 1 })
    for (const [i, x] of [0.499, 0.501].entries()) {
      const pose = []
      pose[12] = point(x, 0.5)
      pose[24] = point(0.5, 0.25)
      pose[26] = point(0.5, 0.625)
      pose[28] = point(0.5, 0.75)
      const rows = measureStandingObservations(view, session.frameSize, pose)
      expect(engine.addFrame({ ...frame(engine, i, ...rows), view }).accepted).toBe(true)
    }
    const rows = engine.snapshot(1).filter(row => row.key.view === view)
    expect(rows.find(row => row.key.proxy === 'hip-shoulder')?.reason).toBe('ambiguous-angular-span')
    expect(rows.find(row => row.key.proxy === 'ankle-knee')?.statistics?.median).toBe(0)
    expect(rows.find(row => row.key.proxy === 'knee-ankle-foot-index')?.reason).toBe('no-valid-samples')
  })

  it.each([[-179, 179], [-90, 90], [-180, 180]])('withholds ambiguous directed summaries at %s and %s', (a, b) => {
    const engine = start()
    for (const [i, value] of [a, b].entries()) {
      engine.addFrame(frame(engine, i, reading(value), reading(value, 'A12'), {
        ...reading(value), observationId: 'lower-leg-inclination', proxy: 'ankle-knee',
        method: 'signed-vertical-inclination',
      }))
    }
    const affected = engine.snapshot(1).filter(r => r.validSampleCount)
    expect(affected).toHaveLength(2)
    for (const row of affected) expect(row).toMatchObject({
      statistics: null, reason: 'ambiguous-angular-span', availability: 'unavailable',
      validSampleCount: 2, totalSampleCount: 2, validSampleProportion: 1, validationStatus: 'unvalidated',
    })
    expect(left(engine, 101).statistics?.median).toBe(b)
  })

  it('keeps ordinary directed samples and bounded included angles linear', () => {
    const engine = start()
    for (const [i, value] of [0, 180].entries()) {
      engine.addFrame(frame(engine, i * 2, reading(177 + i * 2), {
        ...reading(value ? 90 : -90), observationId: 'A05', proxy: 'shoulder', side: 'bilateral',
        method: 'signed-horizontal-inclination',
      }))
      const ankle: StandingObservationResult = {
        ...reading(value), view: 'left-lateral', observationId: 'ankle-included-angle',
        proxy: 'knee-ankle-foot-index', method: 'included-image-angle',
      }
      engine.addFrame({ ...frame(engine, i * 2 + 1, ankle), view: 'left-lateral' })
    }
    const rows = engine.snapshot(3)
    expect(left(engine, 3).statistics).toMatchObject({ median: 178, medianAbsoluteDeviation: 1 })
    expect(rows.find(r => r.key.observationId === 'A05')?.statistics?.median).toBe(0)
    expect(rows.find(r => r.key.observationId === 'ankle-included-angle' && r.key.side === 'left')?.statistics)
      .toMatchObject({ median: 90, minimum: 0, maximum: 180 })
  })
  // Adjacent representable times on either side of 100.2 ms.
  const tick = 2 ** -46
  it.each([
    { now: 100.2 - tick, expired: false },
    { now: 100.2, expired: false },
    { now: 100.2 + tick, expired: true },
  ])('uses the same fractional deadline for snapshots, eviction and delayed delivery at $now', ({ now, expired }) => {
    const sample = (engine: StandingTemporalAggregator) => ({
      ...frame(engine, 1, reading(-4)), timestampMs: 0.2,
    })
    const stored = start()
    expect(stored.addFrame(sample(stored)).accepted).toBe(true)
    const expected = left(stored, now)
    expect(expected.totalSampleCount).toBe(expired ? 0 : 1)
    expect(expected.statistics?.median).toBe(expired ? undefined : -4)

    const delayed = start()
    delayed.snapshot(now)
    expect(delayed.addFrame(sample(delayed))).toEqual(expired
      ? { accepted: false, reason: 'stale-frame' }
      : { accepted: true, evictedFrames: 0 })
    expect(left(delayed, now)).toEqual(expected)

    const incoming = start()
    incoming.addFrame(sample(incoming))
    expect(incoming.addFrame({ ...frame(incoming, 2), timestampMs: now }))
      .toEqual({ accepted: true, evictedFrames: expired ? 1 : 0 })
    expect(left(incoming, now).validSampleCount).toBe(expected.validSampleCount)
  })

  it('expires immediately after a fractional window even at a large clock offset', () => {
    const engine = create({ ...config, windowMs: 0.125 }, session)
    const time = 2 ** 30 + 0.25
    engine.addFrame({ ...frame(engine, 1, reading(0)), timestampMs: time })
    expect(left(engine, time + 0.125).statistics?.median).toBe(0)
    expect(left(engine, time + 0.125 + 2 ** -22).reason).toBe('no-samples')
  })

  it('rejects delayed A frames after A to B to A without consuming current frame IDs', () => {
    const engine = start()
    const retired = frame(engine, 10, reading(99))
    const other = { ...session, sessionId: 'two' }
    engine.reset(other)
    const delayedB = { ...frame(engine, 10, reading(98)), ...other }
    engine.reset(session)
    expect(engine.generation).not.toBe(retired.generation)
    expect(engine.addFrame(retired)).toEqual({ accepted: false, reason: 'session-mismatch' })
    expect(engine.addFrame(frame(engine, 10, reading(-3))).accepted).toBe(true)
    expect(left(engine, 10).statistics?.median).toBe(-3)
    for (let i = 0; i < 100; i++) {
      engine.reset(other)
      expect(engine.addFrame(delayedB)).toEqual({ accepted: false, reason: 'session-mismatch' })
      engine.reset(session)
      expect(engine.addFrame(retired)).toEqual({ accepted: false, reason: 'session-mismatch' })
      expect(engine.addFrame(frame(engine, 0, reading(i))).accepted).toBe(true)
      expect(left(engine, 0).statistics?.median).toBe(i)
    }
  })

  it('isolates independent engines and preserves the current generation after a failed reset', () => {
    const engine = start()
    const current = frame(engine, 0, reading(0))
    expect(start().addFrame(current)).toEqual({ accepted: false, reason: 'session-mismatch' })
    expect(() => engine.reset({ sessionId: 'bad', frameSize: { width: 0, height: 1 } })).toThrow(RangeError)
    expect(engine.addFrame(current).accepted).toBe(true)
  })

  it.each([
    { change: { timestampMs: 5 }, reason: 'duplicate-frame' },
    { change: { frameId: 5 }, reason: 'duplicate-frame' },
    { change: { timestampMs: 4 }, reason: 'out-of-order-frame' },
    { change: { frameId: 4 }, reason: 'out-of-order-frame' },
    { change: { frameId: 1.5 }, reason: 'invalid-frame-id' },
    { change: { timestampMs: NaN }, reason: 'invalid-timestamp' },
    { change: { sessionId: 'other' }, reason: 'session-mismatch' },
    { change: { frameSize: { width: 800, height: 480 } }, reason: 'image-dimensions-mismatch' },
    { change: { frameSize: { width: 640, height: 0 } }, reason: 'invalid-image-dimensions' },
  ])('rejects $reason without advancing the window', ({ change, reason }) => {
    const engine = start()
    engine.addFrame(frame(engine, 5, reading(-1)))
    expect(engine.addFrame({ ...frame(engine, 200, reading(2)), ...change })).toEqual({ accepted: false, reason })
    expect(left(engine, 5).statistics?.median).toBe(-1)
  })

  it('expires on snapshots and incoming frames, including after a pause', () => {
    const engine = start()
    engine.addFrame(frame(engine, 0, reading(3)))
    expect(left(engine, 100).totalSampleCount).toBe(1)
    expect(left(engine, 101).reason).toBe('no-samples')
    expect(() => engine.snapshot(99)).toThrow(RangeError)
    expect(() => engine.snapshot(Infinity)).toThrow(RangeError)
    expect(engine.addFrame(frame(engine, 0))).toEqual({ accepted: false, reason: 'duplicate-frame' })
    engine.snapshot(200)
    expect(engine.addFrame(frame(engine, 50))).toEqual({ accepted: false, reason: 'stale-frame' })
    engine.addFrame(frame(engine, 201, reading(1)))
    expect(engine.addFrame(frame(engine, 302, reading(4)))).toEqual({ accepted: true, evictedFrames: 1 })
    expect(left(engine, 302).statistics?.median).toBe(4)
  })

  it('bounds long sessions by frame count, including empty detections', () => {
    const engine = create({ ...config, maxFrames: 3 }, session)
    for (let i = 0; i < 1000; i++) engine.addFrame(frame(engine, i, reading(i)))
    engine.addFrame(frame(engine, 1000))
    expect(left(engine, 1000)).toMatchObject({
      totalSampleCount: 3, validSampleCount: 2, firstTimestampMs: 998, statistics: { median: 998.5 },
    })
  })

  it('resets frame identity, time and dimensions only for a new session', () => {
    const engine = start()
    engine.addFrame(frame(engine, 300, reading(1)))
    expect(() => engine.reset(session)).toThrow(RangeError)
    expect(left(engine, 300).validSampleCount).toBe(1)
    const next = { sessionId: 'two', frameSize: { width: 320, height: 240 } }
    engine.reset(next)
    expect(left(engine, 0).reason).toBe('no-samples')
    expect(engine.addFrame(frame(engine, 301))).toEqual({ accepted: false, reason: 'session-mismatch' })
    expect(engine.addFrame({ ...frame(engine, 0, reading(-5)), ...next }).accepted).toBe(true)
    expect(left(engine, 0).statistics?.median).toBe(-5)
  })

  it('copies readings and isolates returned snapshots', () => {
    const engine = start()
    const row = reading(1)
    engine.addFrame(frame(engine, 0, row))
    Object.assign(row, { value: 99 })
    const result = left(engine, 0)
    Object.assign(result.key, { unit: 'px' })
    Object.assign(result.sharedObservationIds, { 0: 'bad' })
    expect(left(engine, 0)).toMatchObject({ key: { unit: 'deg' }, sharedObservationIds: ['A11', 'A12'], statistics: { median: 1 } })
  })

  it.each([{ maxFrames: 0 }, { maxFrames: 1.5 }, { minValidSamples: 11 }, { minValidSamples: 0 },
    { windowMs: Infinity }, { windowMs: -1 }])('rejects invalid parameters %o', change => {
    expect(() => create({ ...config, ...change }, session)).toThrow(RangeError)
  })
})
