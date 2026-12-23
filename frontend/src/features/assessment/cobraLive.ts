import { cobraChannels, measureCobra, type CobraSide } from '../../../../shared/pose/cobraMeasurements'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import { channelKey, type AngleDrawingFrame } from '../../../../shared/pose/standingVisualization'
import { createMeasurementTemporalAggregator } from '../../../../shared/standing/temporal'
import { liveSettings, type LiveReading } from './standingLive'

type CobraObservation = ReturnType<typeof measureCobra>['observations'][number]
export type CobraFrameIssue = 'waiting-for-frame' | 'no-person' | 'stale-frame' | 'invalid-image-dimensions'
export type CobraReadingIssue = Exclude<CobraObservation['reason'], null> | 'waiting-for-newer-frame'
type CobraReading = {
  median: LiveReading
  current: LiveReading
  issue: CobraReadingIssue | null
  validSamples: number
}
type CobraReadout = { channels: readonly CobraReading[]; frameIssue: CobraFrameIssue | null }

function createSession(side: CobraSide, width: number, height: number) {
  const frameSize = { width, height }
  const info = { sessionId: 'cobra', frameSize }
  const engine = createMeasurementTemporalAggregator(liveSettings, info, cobraChannels(side))
  return { info, engine, lastTime: -1, available: [] as boolean[], observations: [] as CobraObservation[] }
}

export function createCobraLive(now = () => performance.now()) {
  let side: CobraSide | undefined
  let session: ReturnType<typeof createSession> | undefined
  let frameId = 0
  let lossTime = -1
  let readout: CobraReadout = { channels: [], frameIssue: 'waiting-for-frame' }
  const listeners = new Set<() => void>()
  const clears = new Set<() => void>()

  function publish(channels: readonly CobraReading[], frameIssue: CobraFrameIssue | null = null) {
    const previous = readout.channels
    if (frameIssue === readout.frameIssue && channels.length === previous.length && channels.every((row, i) =>
      row.median === previous[i].median && row.current === previous[i].current &&
      row.issue === previous[i].issue && row.validSamples === previous[i].validSamples)) return
    readout = { channels, frameIssue }
    listeners.forEach(listener => listener())
  }

  function invalidate(issue: CobraFrameIssue = 'waiting-for-frame') {
    session = undefined
    lossTime = -1
    clears.forEach(clear => clear())
    publish([], issue)
  }

  function begin(width: number, height: number) {
    const nearSide = side
    if (!nearSide) return
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
      invalidate('invalid-image-dimensions')
      return
    }
    const timestampMs = now()
    if (session && (session.info.frameSize.width !== width || session.info.frameSize.height !== height ||
        (session.lastTime >= 0 && timestampMs > session.lastTime + liveSettings.windowMs))) invalidate()
    const current = session ??= createSession(nearSide, width, height)
    const id = ++frameId
    const deadline = timestampMs + liveSettings.windowMs
    const isCurrent = () => session === current && id === frameId && now() <= deadline
    let consumed = false
    return (pose: DetectedPose | undefined, completedAt: number): AngleDrawingFrame | undefined => {
      if (consumed || session !== current || id !== frameId) return
      consumed = true
      if (!Number.isFinite(timestampMs) || timestampMs < 0 || !Number.isFinite(completedAt) ||
          completedAt < timestampMs || timestampMs < current.lastTime || timestampMs <= lossTime) return
      if (Math.max(now(), completedAt) > deadline || !pose?.landmarks.length) {
        invalidate(pose?.landmarks.length ? 'stale-frame' : 'no-person')
        lossTime = timestampMs
        return
      }
      const { frameSize } = current.info
      const { observations, drawings } = measureCobra(frameSize, pose.landmarks, nearSide)
      const tied = timestampMs === current.lastTime
      if (!tied) {
        const accepted = current.engine.addFrame({
          ...current.info, frameId: id, timestampMs, generation: current.engine.generation,
          view: observations[0].view, observations,
        })
        if (!accepted.accepted) return
        current.lastTime = timestampMs
      }
      current.available = observations.map((value, i) =>
        value.availability === 'available' && (!tied || current.available[i]))
      current.observations = observations
      if (!readout.channels.length || current.available.some((available, i) =>
        available && readout.channels[i].current === null)) {
        // A brief valid detection must reach the panel before the next periodic refresh.
        refresh()
      } else {
        publish(readout.channels.map((row, i) => current.available[i] ? row : {
          ...row, median: null, current: null, issue: observations[i].reason ?? 'waiting-for-newer-frame',
        }))
      }
      const availableDrawings = tied ? drawings.filter(drawing =>
        observations.some((row, i) => current.available[i] && drawing.key === channelKey(row))) : drawings
      return { size: frameSize, drawings: availableDrawings, isCurrent }
    }
  }

  function refresh() {
    if (!session || session.lastTime < 0) return
    const time = now()
    if (time > session.lastTime + liveSettings.windowMs) {
      invalidate('stale-frame')
      return
    }
    const { engine, observations, available } = session
    publish(engine.snapshot(time).map((summary, i) => ({
      median: available[i] ? summary.statistics?.median ?? null : null,
      current: available[i] ? observations[i].value : null,
      issue: available[i] ? null : observations[i].reason ?? 'waiting-for-newer-frame',
      validSamples: summary.validSampleCount,
    })))
  }

  return {
    begin, invalidate, refresh,
    select(next?: CobraSide) { invalidate(); side = next },
    snapshot: () => readout,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    onInvalidate(clear: () => void) {
      clears.add(clear)
      return () => { clears.delete(clear) }
    },
  }
}

export type CobraLive = ReturnType<typeof createCobraLive>
