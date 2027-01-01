import {
  bridgeChannels, bridgeMeasurements, measureBridge, type BridgeSide,
} from '../../../../shared/pose/bridgeMeasurements'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import type { AngleDrawingFrame } from '../../../../shared/pose/standingVisualization'
import { createMeasurementTemporalAggregator } from '../../../../shared/standing/temporal'
import { liveSettings } from './standingLive'

type Frame = ReturnType<typeof measureBridge>
type MeasurementId = typeof bridgeMeasurements[number]['id']
export type BridgeSnapshot = {
  side: BridgeSide
  medians: Record<MeasurementId, number | null>
}
type Readout = {
  rows: { current: number | null; median: number | null; samples: number; reason: Frame['observations'][number]['reason'] }[]
  issue?: string
  retained?: BridgeSnapshot
  footInclination?: number | null
  footChange?: number
}

// A point moving farther than its previous segment length in one frame is
// a tracking discontinuity. Use image geometry rather than a clinical cutoff.
function landmarkJump(previous: Frame, next: Frame, width: number, height: number) {
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot((a.x - b.x) * width, (a.y - b.y) * height)
  return previous.drawings.some(segment => {
    if (segment.reference === 'included') return false
    const current = next.drawings.find(drawing => drawing.key === segment.key)
    if (!current) return false
    const length = distance(segment.vertex, segment.end)
    return distance(segment.vertex, current.vertex) > length || distance(segment.end, current.end) > length
  })
}

function createSession(side: BridgeSide, width: number, height: number) {
  const info = { sessionId: 'bridge', frameSize: { width, height } }
  const engine = createMeasurementTemporalAggregator(liveSettings, info, bridgeChannels(side))
  return { info, engine, lastTime: -1, frame: undefined as Frame | undefined, initialFoot: undefined as number | undefined }
}

export function createBridgeLive(now = () => performance.now()) {
  let side: BridgeSide | undefined
  let session: ReturnType<typeof createSession> | undefined
  let hold: { deadline: number; active: boolean; retained?: BridgeSnapshot } | undefined
  let frameId = 0
  let readout: Readout = { rows: [] }
  const listeners = new Set<() => void>()
  const clears = new Set<() => void>()

  function publish(next: Readout) {
    readout = next
    listeners.forEach(listener => listener())
  }

  function invalidate(issue?: string) {
    session = undefined
    clears.forEach(clear => clear())
    publish({ rows: [], issue, retained: hold?.retained })
  }

  function refresh() {
    if (!session?.frame || !side) return
    const time = Math.min(now(), hold?.deadline ?? Infinity)
    if (time > session.lastTime + liveSettings.windowMs) {
      invalidate('Waiting for a fresh camera frame.')
      return
    }
    const { frame } = session
    const rows = session.engine.snapshot(time).map(({ statistics, validSampleCount }, i) => {
      const { value, reason } = frame.observations[i]
      return {
        current: value, median: value === null ? null : statistics?.median ?? null,
        samples: validSampleCount, reason,
      }
    })
    if (hold?.active && bridgeMeasurements.some((_, i) => rows[i].median !== null)) {
      const medians = Object.fromEntries(bridgeMeasurements.map(({ id }, i) => [id, rows[i].median]))
      hold.retained = { side, medians: medians as BridgeSnapshot['medians'] }
    }
    const footInclination = frame.footInclination
    const footChange = footInclination != null && session.initialFoot != null
      ? footInclination - session.initialFoot : undefined
    publish({ rows, retained: hold?.retained, footInclination, footChange })
  }

  function begin(width: number, height: number) {
    const nearSide = side
    const timestampMs = now()
    if (!nearSide || (hold && (!hold.active || timestampMs > hold.deadline))) return
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
      invalidate('Waiting for valid camera dimensions.')
      return
    }
    if (session && (session.info.frameSize.width !== width || session.info.frameSize.height !== height ||
      (session.lastTime >= 0 && timestampMs > session.lastTime + liveSettings.windowMs))) invalidate()
    const current = session ??= createSession(nearSide, width, height)
    const id = ++frameId
    const deadline = Math.min(timestampMs + liveSettings.windowMs, hold?.deadline ?? Infinity)
    const isCurrent = () => session === current && frameId === id && now() <= deadline
    let consumed = false
    return (pose: DetectedPose | undefined, completedAt: number): AngleDrawingFrame | undefined => {
      if (consumed || session !== current || frameId !== id) return
      consumed = true
      if (!Number.isFinite(timestampMs) || !Number.isFinite(completedAt) ||
        timestampMs < 0 || completedAt < timestampMs || timestampMs <= current.lastTime) return
      if (Math.max(now(), completedAt) > deadline) {
        if (!hold || deadline < hold.deadline) invalidate('Waiting for a fresh camera frame.')
        return
      }
      if (!pose?.landmarks.length) {
        if (hold) hold.active = false
        invalidate('Bring the camera-facing side into view.')
        return
      }
      const { frameSize } = current.info
      const frame = measureBridge(frameSize, pose.landmarks, nearSide)
      const previousDirection = current.frame?.direction
      if (current.frame && (previousDirection && frame.direction && previousDirection !== frame.direction ||
        landmarkJump(current.frame, frame, width, height))) {
        invalidate('Landmarks shifted abruptly. Check the camera-facing side and tracking.')
        return
      }
      const accepted = current.engine.addFrame({
        ...current.info, generation: current.engine.generation, frameId: id, timestampMs,
        view: frame.observations[0].view, observations: frame.observations,
      })
      if (!accepted.accepted) return
      current.lastTime = timestampMs
      current.frame = frame
      if (frame.footInclination != null) current.initialFoot ??= frame.footInclination
      refresh()
      return { size: frameSize, drawings: frame.drawings, isCurrent }
    }
  }

  return {
    begin, invalidate, refresh,
    select(next?: BridgeSide) {
      if (next && (side && side !== next || hold?.retained && hold.retained.side !== next)) hold = undefined
      side = next
      invalidate()
    },
    startHold(deadline: number) {
      hold = { deadline, active: true, retained: hold?.retained }
      invalidate()
    },
    resetHold() {
      hold = undefined
      invalidate()
    },
    freeze() {
      if (hold?.active) {
        refresh()
        hold.active = false
        invalidate()
      }
      return hold?.retained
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

export type BridgeLive = ReturnType<typeof createBridgeLive>
