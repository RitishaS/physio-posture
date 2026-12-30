import { cobraChannels, cobraMeasurements, measureCobra, type CobraSide } from '../../../../shared/pose/cobraMeasurements'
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
export type CobraSnapshot = {
  side: CobraSide
  medians: Record<typeof cobraMeasurements[number]['id'], number | null>
}
type CobraReadout = {
  channels: readonly CobraReading[]
  frameIssue: CobraFrameIssue | null
  retained?: CobraSnapshot
}

function createSession(side: CobraSide, width: number, height: number) {
  const frameSize = { width, height }
  const info = { sessionId: 'cobra', frameSize }
  const engine = createMeasurementTemporalAggregator(liveSettings, info, cobraChannels(side))
  return { info, engine, lastTime: -1, available: [] as boolean[], observations: [] as CobraObservation[] }
}

export function createCobraLive(now = () => performance.now()) {
  let side: CobraSide | undefined
  let session: ReturnType<typeof createSession> | undefined
  let hold: { deadline: number; active: boolean; retained?: CobraSnapshot } | undefined
  let frameId = 0
  let lossTime = -1
  let readout: CobraReadout = { channels: [], frameIssue: 'waiting-for-frame' }
  const listeners = new Set<() => void>()
  const clears = new Set<() => void>()

  function publish(channels: readonly CobraReading[], frameIssue: CobraFrameIssue | null = null) {
    const previous = readout.channels
    const retained = hold?.retained
    if (retained === readout.retained && frameIssue === readout.frameIssue &&
      channels.length === previous.length && channels.every((row, i) =>
      row.median === previous[i].median && row.current === previous[i].current &&
      row.issue === previous[i].issue && row.validSamples === previous[i].validSamples)) return
    readout = { channels, frameIssue, ...(retained ? { retained } : {}) }
    listeners.forEach(listener => listener())
  }

  function invalidate(issue: CobraFrameIssue = 'waiting-for-frame') {
    // Tracking can disappear before React processes the pause. Capture the whole
    // eligible window here, including frames since the last panel refresh.
    if (hold?.active && session) {
      const latest = snapshotAt(Math.min(now(), hold.deadline))
      if (latest) hold.retained = latest
    }
    session = undefined
    lossTime = -1
    clears.forEach(clear => clear())
    publish([], issue)
  }

  function begin(width: number, height: number) {
    const nearSide = side
    if (!nearSide || (hold && !hold.active)) return
    const timestampMs = now()
    if (hold && timestampMs > hold.deadline) return
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
      invalidate('invalid-image-dimensions')
      return
    }
    if (session && (session.info.frameSize.width !== width || session.info.frameSize.height !== height ||
        (session.lastTime >= 0 && timestampMs > session.lastTime + liveSettings.windowMs))) invalidate()
    const current = session ??= createSession(nearSide, width, height)
    const id = ++frameId
    const deadline = timestampMs + liveSettings.windowMs
    const isCurrent = () => session === current && id === frameId && now() <= deadline &&
      (!hold || now() <= hold.deadline)
    let consumed = false
    return (pose: DetectedPose | undefined, completedAt: number): AngleDrawingFrame | undefined => {
      if (consumed || session !== current || id !== frameId) return
      consumed = true
      if (!Number.isFinite(timestampMs) || timestampMs < 0 || !Number.isFinite(completedAt) ||
          completedAt < timestampMs || timestampMs < current.lastTime || timestampMs <= lossTime) return
      const deliveredAt = Math.max(now(), completedAt)
      if (hold && deliveredAt > hold.deadline) return
      if (deliveredAt > deadline || !pose?.landmarks.length) {
        invalidate(pose?.landmarks.length ? 'stale-frame' : 'no-person')
        if (hold && !pose?.landmarks.length) hold.active = false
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

  function readingsAt(time: number): CobraReading[] {
    if (!session || session.lastTime < 0 || time > session.lastTime + liveSettings.windowMs) return []
    const { engine, observations, available } = session
    return engine.snapshot(time).map((summary, i) => ({
      median: available[i] ? summary.statistics?.median ?? null : null,
      current: available[i] ? observations[i].value : null,
      issue: available[i] ? null : observations[i].reason ?? 'waiting-for-newer-frame',
      validSamples: summary.validSampleCount,
    }))
  }

  function refresh() {
    if (!session || session.lastTime < 0) return
    const readings = readingsAt(Math.min(now(), hold?.deadline ?? Infinity))
    if (readings.length) publish(readings)
    else invalidate('stale-frame')
  }

  function snapshotAt(time: number): CobraSnapshot | undefined {
    const readings = readingsAt(time)
    if (!side || !readings.some(row => row.median !== null)) return
    const medians = Object.fromEntries(cobraMeasurements.map(({ id }, i) =>
      [id, readings[i].median])) as CobraSnapshot['medians']
    return { side, medians }
  }

  function startHold(deadline: number) {
    // A new active interval always needs its own five samples.
    const retained = hold?.retained
    hold = { deadline, active: true, retained }
    session = undefined
    invalidate()
  }

  function resetHold() {
    hold = undefined
    invalidate()
  }

  function freeze() {
    if (!hold) return snapshotAt(now())
    if (hold.active) {
      invalidate()
      hold.active = false
    }
    return hold.retained
  }

  return {
    begin, invalidate, refresh, startHold, resetHold, freeze,
    select(next?: CobraSide) {
      if (next && ((side && side !== next) || (hold?.retained && next !== hold.retained.side))) hold = undefined
      invalidate()
      side = next
    },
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
