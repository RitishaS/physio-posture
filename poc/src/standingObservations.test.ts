import { describe, expect, it } from 'vitest'
import {
  measureStandingObservations as measure, standingDefinitions, standingDisplayCatalogue,
  type StandingObservationId, type StandingView,
} from '../../shared/standing/observations'
import type { StandingLandmark } from '../../shared/standing/geometry'

const frame = { width: 800, height: 400 }
const point = (x: number, y: number) => ({ x, y, visibility: 1 })

function neutral(): StandingLandmark[] {
  const pose: StandingLandmark[] = []
  pose[2] = point(0.5625, 0.125)
  pose[5] = point(0.4375, 0.125)
  for (const [left, y] of [[7, 0.125], [11, 0.25], [23, 0.5], [25, 0.625], [27, 0.75]]) {
    pose[left] = point(0.5625, y)
    pose[left + 1] = point(0.4375, y)
  }
  pose[31] = point(0.75, 0.75)
  pose[32] = point(0.25, 0.75)
  return pose
}

const verticalIds = ['trunk-inclination', 'ear-shoulder-inclination', 'lower-leg-inclination']
const views: [StandingView, string[]][] = [
  ['anterior', ['A01', 'A04', 'A05', 'A10', 'A11', 'A12', ...verticalIds]],
  ['posterior', ['P02', 'P10', 'posterior-shoulder-inclination', 'posterior-hip-inclination', ...verticalIds]],
  ['left-lateral', ['L10', 'L11', ...verticalIds, 'ankle-included-angle']],
  ['right-lateral', ['L10', 'L11', ...verticalIds, 'ankle-included-angle']],
]

describe('Standing catalogue and result contract', () => {
  it.each(views)('exposes one display entry per physical channel for %s', view => {
    const display = standingDisplayCatalogue(view)
    const lateral = view.endsWith('lateral')
    expect(display).toHaveLength(lateral ? 5 : 8)
    expect(new Set(display.map(d => d.proxy + d.side)).size).toBe(display.length)
    const rows = measure(view, frame, neutral())
    for (const entry of display) {
      const { sharedObservationIds, interpretation, label, ...key } = entry
      expect(label).toBeTruthy()
      expect(interpretation).toBe('geometric-proxy')
      expect(key.unit).toBe('deg')
      expect(key.proxy).not.toBe('eye')
      expect(rows).toContainEqual(expect.objectContaining(key))
      expect(rows.filter(r => r.proxy === key.proxy && r.side === key.side && r.method === key.method)
        .map(r => r.observationId)).toEqual(sharedObservationIds)
    }
  })

  it.each(['anterior', 'posterior'] as const)('%s checks every midpoint source and uses both sides', view => {
    for (const [id, sources] of [
      ['trunk-inclination', [23, 24, 11, 12]],
      ['ear-shoulder-inclination', [11, 12, 7, 8]],
    ] as const) {
      for (const index of sources) {
        const pose = neutral()
        pose[index] = undefined
        expect(measure(view, frame, pose, [id])[0].reason).toBe('missing-image-landmark')
        pose[index] = { ...point(0.5, 0.25), visibility: 0 }
        expect(measure(view, frame, pose, [id])[0].reason).toBe('visibility-below-threshold')
      }
      for (const sign of [-1, 1]) {
        const pose = neutral()
        const [, , upper] = sources
        const delta = upper === 11 ? 0.25 : 0.125
        pose[upper] = point(0.5625 + sign * delta, upper === 11 ? 0.25 : 0.125)
        // Preserve a nonzero pair span even when the shifted point meets its counterpart.
        if (upper === 7) {
          pose[7] = point(0.625 + sign * delta, 0.125)
          pose[8] = point(0.375, 0.125)
        }
        expect(measure(view, frame, pose, [id])[0]).toMatchObject({ side: 'bilateral', value: 45 * sign })
      }
    }
    const pose = neutral()
    pose[25] = point(0.625, 0.625)
    pose[26] = point(0.375, 0.625)
    expect(measure(view, frame, pose, ['lower-leg-inclination']).map(r => [r.side, r.value]))
      .toEqual([['left', 45], ['right', -45]])
    expect(measure(view, frame, pose, ['ankle-included-angle']).every(r => r.reason === 'unsupported-view')).toBe(true)
  })

  it.each(['left-lateral', 'right-lateral'] as const)('%s requires only the selected side', view => {
    const offset = view === 'left-lateral' ? 0 : 1
    const side = offset ? 'right' : 'left'
    const sign = offset ? -1 : 1
    const pose: StandingLandmark[] = []
    pose[7 + offset] = point(0.5 + sign * 0.1875, 0.125)
    pose[11 + offset] = point(0.5 + sign * 0.125, 0.25)
    pose[23 + offset] = point(0.5, 0.5)
    pose[25 + offset] = point(0.5 + sign * 0.0625, 0.625)
    pose[27 + offset] = point(0.5, 0.75)
    pose[31 + offset] = point(0.5 + sign * 0.125, 0.75)
    const rows = measure(view, frame, pose)
    expect(rows.every(r => r.side === side && r.availability === 'available')).toBe(true)
    for (const id of verticalIds) expect(rows.find(r => r.observationId === id)?.value).toBe(45 * sign)
    expect(rows.find(r => r.observationId === 'ankle-included-angle')?.value).toBeCloseTo(45)
    for (const [id, sources] of [
      ['ear-shoulder-inclination', [7, 11]], ['trunk-inclination', [11, 23]],
      ['lower-leg-inclination', [25, 27]], ['ankle-included-angle', [25, 27, 31]],
    ] as const) {
      for (const index of sources) {
        const missing = neutral()
        missing[index + offset] = null
        expect(measure(view, frame, missing, [id])[0]).toMatchObject({ side, value: null, reason: 'missing-image-landmark' })
      }
    }
  })
  it('defines each roadmap ID exactly once', () => {
    expect(standingDefinitions.flatMap(d => d.ids).sort()).toEqual([...new Set(views.flatMap(v => v[1]))].sort())
  })

  it.each(views)('returns only applicable neutral measurements for %s', (view, ids) => {
    const rows = measure(view, frame, neutral())
    expect([...new Set(rows.map(r => r.observationId))]).toEqual(ids)
    for (const row of rows) {
      expect(row).toMatchObject({
        view, availability: 'available', value: row.observationId === 'ankle-included-angle' ? 90 : 0, reason: null,
        projection: 'image-plane', validationStatus: 'unvalidated',
      })
    }
  })

  it('rejects explicit view mismatches without measuring or relabelling', () => {
    const rows = measure('posterior', frame, neutral(), ['A04', 'P02'])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      observationId: 'A04', view: 'posterior', side: 'bilateral', value: null, unit: 'px',
      availability: 'unavailable', reason: 'unsupported-view',
    })
    expect(rows[1]).toMatchObject({ observationId: 'P02', value: 0 })
  })

  it('does not default an unknown view to anterior', () => {
    const rows = measure('diagonal', frame, neutral())
    expect(new Set(rows.map(r => r.observationId)).size).toBe(16)
    for (const row of rows) expect(row).toMatchObject({
      view: 'diagonal', availability: 'unavailable', reason: 'unsupported-view', value: null,
    })
  })
})

const pairs: [StandingObservationId, StandingView, number, number, string, string][] = [
  ['A01', 'anterior', 2, 5, 'eye', 'deg'],
  ['A04', 'anterior', 11, 12, 'shoulder', 'px'],
  ['A05', 'anterior', 11, 12, 'shoulder', 'deg'],
  ['A10', 'anterior', 23, 24, 'hip', 'deg'],
  ['P02', 'posterior', 11, 12, 'shoulder', 'px'],
  ['posterior-shoulder-inclination', 'posterior', 11, 12, 'shoulder', 'deg'],
  ['posterior-hip-inclination', 'posterior', 23, 24, 'hip', 'deg'],
]

describe('bilateral projected proxies', () => {
  it.each(pairs)('%s preserves signed order across screen positions', (id, view, index, right, proxy, unit) => {
    for (const sign of [-1, 1]) {
      for (const dx of [-0.125, 0.125]) {
        const pose: StandingLandmark[] = []
        pose[index] = point(0.5, 0.5)
        pose[right] = point(0.5 + dx, 0.5 + sign * 0.25)
        expect(measure(view, frame, pose, [id])).toEqual([{
          observationId: id, view, side: 'bilateral', proxy, unit, projection: 'image-plane',
          method: unit === 'px' ? 'signed-vertical-difference' : 'signed-horizontal-inclination',
          availability: 'available', reason: null, validationStatus: 'unvalidated',
          value: sign * (unit === 'px' ? 100 : 45),
        }])
      }
    }
  })

  it.each(pairs)('%s preserves rejected landmark reasons', (id, view, index, right) => {
    const pose = neutral()
    pose[index] = point(NaN, 0)
    expect(measure(view, frame, pose, [id])[0]).toMatchObject({
      value: null, availability: 'unavailable', reason: 'non-finite-image-coordinate',
    })
    pose[index] = pose[right]
    expect(measure(view, frame, pose, [id])[0].reason).toBe('degenerate-vector')
  })

  it('does not silently replace missing eyes with ears', () => {
    const pose = neutral()
    pose[7] = pose[2]
    pose[8] = pose[5]
    pose[2] = null
    const rows = measure('anterior', frame, pose)
    expect(rows[0].reason).toBe('missing-image-landmark')
    expect(rows.slice(1).every(row => row.availability === 'available')).toBe(true)
  })
})

const knees: [StandingView, StandingObservationId[]][] = [
  ['anterior', ['A11', 'A12']], ['posterior', ['P10']],
  ['left-lateral', ['L10', 'L11']], ['right-lateral', ['L10', 'L11']],
]

describe('signed knee turns', () => {
  it.each(knees)('%s reports independent turns and identical directional aliases', (view, ids) => {
    const pose = neutral()
    pose[27] = point(0.5, 0.75)
    pose[28] = point(0.5, 0.75)
    const rows = measure(view, frame, pose, ids)
    const sides = view === 'left-lateral' ? ['left'] : view === 'right-lateral' ? ['right'] : ['left', 'right']
    expect(rows).toHaveLength(sides.length * ids.length)
    for (const side of sides) {
      for (const observationId of ids) {
        expect(rows).toContainEqual({
          observationId, view, side, value: side === 'left' ? 45 : -45, unit: 'deg',
          method: 'signed-joint-deviation', projection: 'image-plane', proxy: 'hip-knee-ankle',
          validationStatus: 'unvalidated', availability: 'available', reason: null,
        })
      }
    }
  })

  it.each(knees)('%s handles missing, obscured and reversed segments', (view, ids) => {
    const pose = neutral()
    const offset = view === 'right-lateral' ? 1 : 0
    const failures: [StandingLandmark, string][] = [
      [undefined, 'missing-image-landmark'], [{ ...point(0.5, 0.5), visibility: 0 }, 'visibility-below-threshold'],
      [pose[23 + offset], 'ambiguous-reversal'], [point(0.5, 2), 'image-landmark-out-of-frame'],
    ]
    for (const [bad, reason] of failures) {
      pose[27 + offset] = bad
      const rows = measure(view, frame, pose, ids)
      expect(rows.filter(r => r.reason === reason && r.value === null)).toHaveLength(ids.length)
      if (view === 'anterior' || view === 'posterior') {
        expect(rows.filter(r => r.side === 'right' && r.value === 0)).toHaveLength(ids.length)
      }
    }
  })

  it.each(['left-lateral', 'right-lateral'] as const)('%s works without the far leg', view => {
    const pose = neutral()
    const far = view === 'left-lateral' ? 1 : 0
    for (const index of [23, 25, 27]) pose[index + far] = undefined
    expect(measure(view, frame, pose, ['L10', 'L11']).map(r => r.value)).toEqual([0, 0])
    const ankle = view === 'left-lateral' ? 27 : 28
    const x = ankle === 27 ? 0.5625 : 0.4375
    for (const direction of [-1, 1]) {
      pose[ankle] = point(x - direction * 0.0625, 0.75)
      expect(measure(view, frame, pose, ['L10', 'L11']).map(r => r.value)).toEqual([45 * direction, 45 * direction])
    }
  })

  it('allows one directional ID without emitting its counterpart', () => {
    expect(measure('anterior', frame, neutral(), ['A12']).map(r => r.observationId)).toEqual(['A12', 'A12'])
  })
})

it.each(views)('preserves unavailable outcomes across %s for invalid frames or absent poses', view => {
  for (const size of [undefined, { width: 0, height: 400 }, { width: 800, height: Infinity }]) {
    for (const row of measure(view, size, neutral())) {
      expect(row).toMatchObject({ availability: 'unavailable', value: null, reason: 'invalid-image-dimensions' })
    }
  }
  for (const row of measure(view, frame, null)) expect(row.reason).toBe('missing-image-landmark')
})
