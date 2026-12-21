import { standingSnapshot, type StandingSnapshot } from './standingPersistence'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import type { StandingFrame } from '../../../../shared/pose/standingVisualization'
import { selectStandingSide, type FrameSize } from '../../../../shared/standing/geometry'
import {
  measureStandingObservations, standingDisplayCatalogue, type StandingObservationResult, type StandingView,
} from '../../../../shared/standing/observations'
import {
  createStandingTemporalAggregator, type StandingTemporalAggregator, type StandingTemporalResult,
} from '../../../../shared/standing/temporal'

const assessmentViews = new Map<string, StandingView>([
  ['posture-anterior', 'anterior'],
  ['posture-posterior', 'posterior'],
  ['posture-left', 'left-lateral'],
  ['posture-right', 'right-lateral'],
])

export function standingView(id: string | undefined) {
  return id ? assessmentViews.get(id) : undefined
}

// Engineering defaults shared by the display and final eligible hold window.
export const liveSettings = { windowMs: 2000, maxFrames: 120, minValidSamples: 5, refreshMs: 500 }

export function standingAdapter(view: StandingView) {
  const rows = standingDisplayCatalogue(view)
  const ids = [...new Set(rows.map(row => row.observationId))]
  return {
    view,
    rows,
    measure(size: FrameSize, pose: DetectedPose) {
      return measureStandingObservations(view, size, pose.landmarks, ids)
    },
  }
}

export type LiveReading = number | null

const anteriorLandmarks = ['shoulder', 'hip', 'knee', 'ankle'] as const

type AnteriorFrameDetails = {
  points: readonly {
    side: 'left' | 'right'
    landmark: typeof anteriorLandmarks[number]
    x?: number
    y?: number
    visibility?: number
  }[]
  measurements: readonly StandingObservationResult[]
}

type AnteriorDiagnostics = {
  points: AnteriorFrameDetails['points']
  measurements: readonly {
    frame: StandingObservationResult
    medianAvailable: boolean
    waitingForNewerFrame: boolean
    rolling?: StandingTemporalResult
  }[]
}

function anteriorFrameDetails(pose: DetectedPose, observations: readonly StandingObservationResult[]): AnteriorFrameDetails {
  return {
    points: (['left', 'right'] as const).flatMap(side => {
      const points = selectStandingSide(pose.landmarks, side)
      return anteriorLandmarks.map(landmark => {
        const point = points[landmark]
        return { side, landmark, x: point?.x, y: point?.y, visibility: point?.visibility }
      })
    }),
    measurements: observations.filter(({ proxy }) => proxy === 'shoulder' || proxy === 'hip' || proxy === 'hip-knee-ankle'),
  }
}

type AccountFrame = (pose: DetectedPose | undefined, width: number, height: number) => void
type Session = {
  sessionId: string
  frameSize: FrameSize
  engine: StandingTemporalAggregator
  available: boolean[]
  lastTime: number
}

// A single consumer per execution. The optional local diagnostic view holds one
// current frame's relevant scalars while open. Aggregation stores measurements only.
export function createStandingLive(settings = liveSettings, now = () => performance.now()) {
  let active: ReturnType<typeof standingAdapter> | undefined
  let session: Session | undefined
  let sequence = 0
  let frameId = 0
  let readings: readonly LiveReading[] = []
  let anteriorFrame: AnteriorFrameDetails | undefined
  let anteriorReadout: AnteriorDiagnostics | undefined
  const listeners = new Set<() => void>()
  const diagnosticListeners = new Set<() => void>()
  const clears = new Set<() => void>()

  function publish(next: readonly LiveReading[]) {
    if (next.length === readings.length && next.every((value, i) => value === readings[i])) return
    readings = next
    listeners.forEach(listener => listener())
  }

  function publishDiagnostics(next?: AnteriorDiagnostics) {
    if (next === anteriorReadout) return
    anteriorReadout = next
    diagnosticListeners.forEach(listener => listener())
  }

  function clearDiagnostics() {
    anteriorFrame = undefined
    publishDiagnostics()
  }

  let lossBoundary = -1
  let hold: { deadline: number; start: number; execution: string; sequence: number; attempt: number;
    view: StandingView; frozen?: StandingSnapshot; invalidated: boolean; account?: AccountFrame } | undefined

  function startHold(start: number, deadline: number, execution: string, sequence: number, attempt: number, account?: AccountFrame) {
    hold = undefined
    invalidate()
    if (active) hold = { start, deadline, execution, sequence, attempt, view: active.view, invalidated: false, account }
  }

  // Accept only callbacks delivered by the deadline. Never wait for pending inference.
  function freeze() {
    if (!hold || now() < hold.deadline) return
    const { execution, sequence, attempt, view, deadline } = hold
    hold.frozen ??= standingSnapshot(execution, sequence, attempt, view, deadline,
      session?.engine.snapshot(deadline) ?? [], session?.available ?? [],
      lossBoundary >= 0 ? 'pose-lost' : hold.invalidated ? 'invalidated' : 'no-samples')
    return hold.frozen
  }

  function discardSession() {
    session = undefined
    clearDiagnostics()
    clears.forEach(clear => clear())
    publish([])
  }

  function invalidate() {
    if (hold) {
      freeze()
      hold.invalidated = true
    }
    lossBoundary = -1
    discardSession()
  }

  function select(view?: StandingView) {
    invalidate()
    if (view && view !== hold?.view) hold = undefined
    active = view && standingAdapter(view)
  }

  function begin(width: number, height: number) {
    const adapter = active
    if (!adapter) return
    const timestampMs = now()
    if (hold && (hold.frozen || timestampMs > hold.deadline || timestampMs < hold.start)) return
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
      invalidate()
      return
    }
    if (!session || session.frameSize.width !== width || session.frameSize.height !== height ||
        (session.lastTime >= 0 && timestampMs > session.lastTime + settings.windowMs)) {
      if (session) invalidate()
      const info = { sessionId: String(++sequence), frameSize: { width, height } }
      session = { ...info, engine: createStandingTemporalAggregator(settings, info), available: [], lastTime: -1 }
    }
    const current = session
    const { sessionId, frameSize, engine } = current
    const { view } = adapter
    const token = { frameId: ++frameId, timestampMs, generation: engine.generation, view, sessionId, frameSize }
    let consumed = false
    return (pose: DetectedPose | undefined, completedAt: number): StandingFrame | undefined => {
      if (consumed || current !== session || token.generation !== engine.generation || token.frameId !== frameId) return
      consumed = true
      // Decide once, before geometry or rendering can carry this callback past the deadline.
      const deliveredAt = now()
      if (hold && (hold.frozen || timestampMs > hold.deadline || completedAt > hold.deadline || deliveredAt > hold.deadline)) return
      if (!Number.isFinite(timestampMs) || timestampMs < 0 || !Number.isFinite(completedAt) ||
          completedAt < timestampMs || timestampMs < current.lastTime) return
      // Loss outlives the discarded aggregation session, even before the first sample.
      if (timestampMs <= lossBoundary) return
      if (!pose?.landmarks.length) {
        hold?.account?.(undefined, width, height)
        lossBoundary = timestampMs
        if (current.lastTime >= 0) discardSession()
        return
      }
      if (Math.max(deliveredAt, completedAt) > timestampMs + settings.windowMs) {
        invalidate()
        return
      }
      const observations = adapter.measure(frameSize, pose)
      // A distinct inference can share a clock tick. It may withdraw readings,
      // but only a strictly newer sample can contribute or restore a channel.
      const tied = timestampMs === current.lastTime
      if (!tied) {
        if (!engine.addFrame({ ...token, observations }).accepted) return
        current.lastTime = timestampMs
        hold?.account?.(pose, width, height)
      }
      current.available = adapter.rows.map((row, i) => (!tied || current.available[i]) &&
        observations.some(o => o.observationId === row.observationId && o.side === row.side && o.availability === 'available'))
      if (view === 'anterior' && diagnosticListeners.size) anteriorFrame = anteriorFrameDetails(pose, observations)
      // Withdraw lost channels immediately, without publishing fresh values at camera FPS.
      if (readings.some((value, i) => value !== null && !current.available[i])) {
        publish(readings.map((value, i) => current.available[i] ? value : null))
      }
      // A tied frame may only draw channels that remained available across the tie.
      return {
        view, size: frameSize,
        observations: tied ? observations.filter(o => adapter.rows.some((row, i) =>
          current.available[i] && row.observationId === o.observationId && row.side === o.side)) : observations,
        isCurrent: () => session === current && token.frameId === frameId &&
          now() <= timestampMs + settings.windowMs,
      }
    }
  }

  function refresh() {
    if (!session || !active || session.lastTime < 0) return
    const current = session
    const adapter = active
    const time = now()
    if (hold && time > hold.deadline) {
      freeze()
      clearDiagnostics()
      publish([])
      return
    }
    if (time > session.lastTime + settings.windowMs) {
      invalidate()
      return
    }
    const results = current.engine.snapshot(time)
    const { available } = current
    const summaries = adapter.rows.map(row => results.find(({ key }) =>
      key.view === row.view && key.observationId === row.observationId && key.side === row.side))
    const next = summaries.map((summary, i) => available[i] ? summary?.statistics?.median ?? null : null)
    publish(next)
    if (anteriorFrame && session === current) {
      publishDiagnostics({
        points: anteriorFrame.points,
        measurements: anteriorFrame.measurements.map(frame => {
          const index = adapter.rows.findIndex(row => row.observationId === frame.observationId && row.side === frame.side)
          return {
            frame, medianAvailable: next[index] != null,
            waitingForNewerFrame: !available[index] && frame.availability === 'available',
            rolling: summaries[index],
          }
        }),
      })
    }
  }

  return {
    select, begin, invalidate, refresh, startHold, freeze,
    cancelHold() { hold = undefined; invalidate() },
    onInvalidate(clear: () => void) {
      clears.add(clear)
      return () => { clears.delete(clear) }
    },
    snapshot: () => readings,
    diagnosticSnapshot: () => anteriorReadout,
    subscribeDiagnostics(listener: () => void) {
      diagnosticListeners.add(listener)
      return () => {
        diagnosticListeners.delete(listener)
        if (!diagnosticListeners.size) clearDiagnostics()
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export type StandingLive = ReturnType<typeof createStandingLive>
