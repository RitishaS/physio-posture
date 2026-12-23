import { expect, it } from 'vitest'
import { standingRetake, standingSnapshot } from './standingPersistence'
import { createStandingTemporalAggregator } from '../../../../shared/standing/temporal'
import { standingAdapter } from './standingLive'

it('stores a median independent of the final frame or overlays and bounds the scalar payload', () => {
  const info = { sessionId: 'private', frameSize: { width: 640, height: 480 } }
  const engine = createStandingTemporalAggregator({ windowMs: 2000, maxFrames: 120, minValidSamples: 5 }, info)
  const adapter = standingAdapter('anterior')
  for (let i = 1; i <= 130; i++) {
    const landmarks = Array.from({ length: 33 }, () => ({ x: .2, y: .5, z: 0, visibility: 1 }))
    landmarks[12].x = .8
    if (i === 130) landmarks[12].y = .7
    const observations = adapter.measure(info.frameSize, { landmarks, worldLandmarks: undefined })
    engine.addFrame({ ...info, generation: engine.generation, frameId: i, timestampMs: i, view: adapter.view, observations })
  }
  const saved = standingSnapshot('execution', 1, 0, adapter.view, 140, engine.snapshot(140), [true])
  expect(saved.measurements[0]).toMatchObject({ value: 0, quality: { total_samples: 120, valid_samples: 120 } })
  const data = JSON.stringify(saved)
  expect(data.length).toBeLessThan(8192)
  expect(data).not.toMatch(/landmark|timestamp|overlay|sessionId|frameId|coordinates|private/i)
})

it('requires a compatible enabled writer only for snapshot-bearing retakes', () => {
  const saved = standingSnapshot('execution', 2, 0, 'left-lateral', 100, [], [])
  expect(standingRetake(undefined, false)).toEqual({})
  expect(standingRetake(saved, false)).toBeNull()
  expect(standingRetake({ ...saved, schema_version: 2 }, true)).toBeNull()
  expect(standingRetake({ ...saved, definition_version: 'future' }, true)).toBeNull()
  expect(standingRetake({ ...saved, capture_policy_version: 'future' }, true)).toBeNull()
  expect(standingRetake(saved, true)).toEqual({ retake_standing_schema_version: 1 })
})
