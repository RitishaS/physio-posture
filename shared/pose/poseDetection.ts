import type { PoseLandmarker, PoseLandmarkerResult } from '@mediapipe/tasks-vision'
import { createInferencePerformance } from './inferencePerformance'
import type { InferencePerformance } from './inferencePerformance'

type Detector = Pick<PoseLandmarker, 'detectForVideo'>

export interface PoseDiagnostics {
  status: 'idle' | 'waiting' | 'detecting' | 'no-person' | 'failed'
  personDetected: boolean
  landmarkCount: number
  fps: number
  inference?: InferencePerformance
}

export const idlePoseDiagnostics: PoseDiagnostics = {
  status: 'idle',
  personDetected: false,
  landmarkCount: 0,
  fps: 0,
}

const lastTimestampByModel = new WeakMap<Detector, number>()
const diagnosticIntervalMs = 500
// Provisional frame-delivery timeout, not a clinical threshold.
const frameStallMs = 1500

export interface DetectedPose {
  landmarks: PoseLandmarkerResult['landmarks'][number]
  worldLandmarks: PoseLandmarkerResult['worldLandmarks'][number] | undefined
}

interface DetectionSource {
  video: HTMLVideoElement
  tracks?: readonly MediaStreamTrack[]
  getLandmarker: () => Detector | undefined
  isCameraActive: () => boolean
  onDiagnostics: (diagnostics: PoseDiagnostics) => void
  onLandmarks?: (landmarks: PoseLandmarkerResult['landmarks'][number] | undefined) => void
  onPose?: (pose: DetectedPose | undefined) => void
  onInferenceStart?: () => (pose: DetectedPose | undefined, completedAt: number, duration: number) => void
  onInterrupted?: (reason: 'camera_disconnected' | 'configuration_changed' | 'inference_error') => void
}

export function createPoseDetection() {
  let cancelLoop: (() => void) | undefined
  let latestPose: DetectedPose | undefined

  function stop() {
    const cancel = cancelLoop
    cancelLoop = undefined
    latestPose = undefined
    cancel?.()
  }

  function start({
    video, tracks = [], getLandmarker, isCameraActive, onDiagnostics, onLandmarks, onPose, onInferenceStart, onInterrupted,
  }: DetectionSource) {
    if (cancelLoop || !getLandmarker() || !isCameraActive()) return

    let cancelFrame: (() => void) | undefined
    let previousFrame: number | string | undefined
    let diagnosticsStatus: PoseDiagnostics['status'] = 'waiting'
    let lastPublishedAt = performance.now()
    let fpsWindowStart: number | undefined
    let completedCalls = 0
    let fps = 0
    const inference = createInferencePerformance()

    let watchdog: ReturnType<typeof setTimeout> | undefined
    const hasMutedTrack = () => tracks.some(track => track.readyState === 'live' && track.muted)
    let muted = hasMutedTrack()
    let generation = 0

    function invalidatePending() {
      generation++
      clearTimeout(watchdog)
      cancelFrame?.()
      cancelFrame = undefined
    }

    const cancelThisLoop = () => {
      invalidatePending()
      for (const track of tracks) {
        track.removeEventListener('ended', updateMute)
        track.removeEventListener('mute', updateMute)
        track.removeEventListener('unmute', updateMute)
      }
      inference.reset()
      publishPose()
    }
    cancelLoop = cancelThisLoop

    function publishPose(pose?: DetectedPose) {
      onLandmarks?.(pose?.landmarks)
      onPose?.(pose)
    }

    function waitForVideo() {
      invalidatePending()
      latestPose = undefined
      if (diagnosticsStatus === 'waiting') return
      diagnosticsStatus = 'waiting'
      fps = 0
      completedCalls = 0
      fpsWindowStart = undefined
      inference.reset()
      publishPose()
      onDiagnostics({ ...idlePoseDiagnostics, status: 'waiting' })
    }

    function fallbackFrame() {
      const quality = video.getVideoPlaybackQuality?.()
      const presented = quality && quality.totalVideoFrames - quality.droppedVideoFrames
      return presented || `time:${video.currentTime}`
    }

    function updateMute() {
      if (cancelLoop !== cancelThisLoop) return
      const next = hasMutedTrack()
      if (next === muted) return
      muted = next
      if (muted) waitForVideo()
      else {
        // Animation callbacks can repeat the frame already visible on unmute.
        if (typeof video.requestVideoFrameCallback !== 'function') previousFrame = fallbackFrame()
        scheduleFrame()
      }
    }

    function scheduleFrame() {
      if (cancelLoop !== cancelThisLoop || muted || cancelFrame) return
      const scheduled = generation
      if (typeof video.requestVideoFrameCallback === 'function') {
        const id = video.requestVideoFrameCallback((_, metadata) => processFrame(metadata.presentedFrames, scheduled))
        cancelFrame = () => video.cancelVideoFrameCallback(id)
      } else {
        const id = requestAnimationFrame(() => {
          processFrame(fallbackFrame(), scheduled)
        })
        cancelFrame = () => cancelAnimationFrame(id)
      }
    }

    function processFrame(frame: number | string, scheduled: number) {
      if (cancelLoop !== cancelThisLoop || scheduled !== generation) return
      cancelFrame = undefined
      const model = getLandmarker()
      const cameraActive = isCameraActive()
      if (!model || !cameraActive) {
        onInterrupted?.(cameraActive ? 'configuration_changed' : 'camera_disconnected')
        stop()
        onDiagnostics(idlePoseDiagnostics)
        return
      }

      if (hasMutedTrack()) {
        updateMute()
        return
      }

      // HAVE_CURRENT_DATA is the minimum needed to read the current frame.
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        waitForVideo()
      } else if (frame !== previousFrame) {
        previousFrame = frame
        const timestamp = Math.max(Math.floor(performance.now()), (lastTimestampByModel.get(model) ?? -1) + 1)
        lastTimestampByModel.set(model, timestamp)

        let result: PoseLandmarkerResult
        const onCompleted = onInferenceStart?.()
        const startedAt = performance.now()
        let completedAt: number
        try {
          result = model.detectForVideo(video, timestamp)
          completedAt = performance.now()
        } catch {
          if (cancelLoop !== cancelThisLoop) return
          onInterrupted?.('inference_error')
          stop()
          onDiagnostics({ ...idlePoseDiagnostics, status: 'failed' })
          return
        }
        if (cancelLoop !== cancelThisLoop || scheduled !== generation) return
        // Only completed, distinct frames refresh the deadline. A stall is
        // a display invalidation, never a synthetic inference or trial stop.
        clearTimeout(watchdog)
        const deadline = ++generation
        watchdog = setTimeout(() => {
          if (cancelLoop !== cancelThisLoop || generation !== deadline) return
          waitForVideo()
          scheduleFrame()
        }, frameStallMs)
        inference.recordCompleted(completedAt - startedAt)

        const landmarks = result.landmarks[0]
        latestPose = landmarks?.length ? { landmarks, worldLandmarks: result.worldLandmarks?.[0] } : undefined

        completedCalls += 1
        fpsWindowStart ??= startedAt
        const elapsed = completedAt - fpsWindowStart
        if (elapsed >= diagnosticIntervalMs) {
          fps = completedCalls * 1000 / elapsed
          fpsWindowStart = completedAt
          completedCalls = 0
        }

        const status = latestPose ? 'detecting' : 'no-person'
        if (status !== diagnosticsStatus || completedAt - lastPublishedAt >= diagnosticIntervalMs) {
          diagnosticsStatus = status
          lastPublishedAt = completedAt
          onDiagnostics({
            status,
            personDetected: Boolean(latestPose),
            landmarkCount: latestPose?.landmarks.length ?? 0,
            fps,
            inference: inference.summarize(),
          })
        }
        publishPose(latestPose)
        if (cancelLoop === cancelThisLoop) onCompleted?.(latestPose, completedAt, completedAt - startedAt)
      }

      scheduleFrame()
    }

    for (const track of tracks) {
      track.addEventListener('ended', updateMute)
      track.addEventListener('mute', updateMute)
      track.addEventListener('unmute', updateMute)
    }
    onDiagnostics({ ...idlePoseDiagnostics, status: 'waiting' })
    scheduleFrame()
  }

  return { start, stop, getLatestPose: () => latestPose }
}
