import { createPoseLandmarkerSession } from '../../../../shared/pose/poseLandmarker'
import { createPoseDetection, type PoseDiagnostics } from '../../../../shared/pose/poseDetection'
import type { PoseModel } from '../../../../shared/pose/poseModels'
import { createSkeletonRenderer } from '../../../../shared/pose/skeletonRenderer'
import type { VisualizationView } from '../../../../shared/pose/postureVisualization'
import type { View } from './assessmentConfig'
import type { AssessmentState } from './assessmentState'
import { traceStandingPose } from './standingTrace'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import type { StandingLive } from './standingLive'
import type { CobraLive } from './cobraLive'
import type { BridgeLive } from './bridgeLive'

const models = createPoseLandmarkerSession()
const poseViews = { front: 'front', back: 'rear', left: 'left_side', right: 'right_side' } satisfies Record<View, VisualizationView>

export type PosePreviewOptions = {
  selectedAngles?: readonly string[]
  mode: 'standing' | 'sitting' | 'general' | 'landmarks' | 'cobra' | 'bridge'; view: View; preferences: AssessmentState['preferences']
}

export type PosePreviewStatus = { message: string; diagnostics?: PoseDiagnostics }
export type PosePreviewFrame = (pose: DetectedPose | undefined, width: number, height: number) => void

export function startPosePreview(video: HTMLVideoElement, canvas: HTMLCanvasElement, stream: MediaStream,
  model: PoseModel, onStatus: (status: PosePreviewStatus) => void, initialOptions: PosePreviewOptions,
  onFrame?: PosePreviewFrame, staticAngleLabels = false, live?: StandingLive, cobraLive?: CobraLive, bridgeLive?: BridgeLive) {
  const tracks = stream.getVideoTracks()
  const renderer = createSkeletonRenderer(canvas, video, {
    bodyGuide: initialOptions.mode === 'standing' || staticAngleLabels, staticAngleLabels,
  })
  const detection = createPoseDetection()
  const lease = models.acquire(model)
  let disposed = false
  let currentMode = initialOptions.mode
  let currentView = initialOptions.view
  let currentPose: DetectedPose | undefined
  const measurementLive = () => currentMode === 'bridge' ? bridgeLive
    : currentMode === 'cobra' ? cobraLive : currentMode === 'standing' ? live : undefined

  function configure({ mode, view, preferences, selectedAngles }: PosePreviewOptions) {
    if (view !== currentView || mode !== currentMode) {
      renderer.render()
      currentMode = mode
      currentView = view
      currentPose = undefined
    }
    const landmarksOnly = mode === 'landmarks'
    renderer.setVisualization(landmarksOnly || mode === 'cobra' || mode === 'bridge' ? 'general' : mode, poseViews[view])
    renderer.setStandingSelection(measurementLive() ? selectedAngles : undefined)
    renderer.setMirrored(preferences.mirror)
    renderer.setStaticSkeletonVisible(preferences.skeleton)
    renderer.setAllLandmarksVisible(preferences.landmarks)
    renderer.setLandmarkMarkersVisible(landmarksOnly || mode === 'cobra' || mode === 'bridge' ? preferences.landmarks : true)
    renderer.setReferenceLinesVisible(!landmarksOnly && preferences.reference)
    renderer.setDeviationLinesVisible(!landmarksOnly && preferences.deviation)
  }

  configure(initialOptions)
  const unsubscribe = live?.onInvalidate(renderer.clearStandingFrame)
  const unsubscribeCobra = cobraLive?.onInvalidate(renderer.clearStandingFrame)
  const unsubscribeBridge = bridgeLive?.onInvalidate(renderer.clearStandingFrame)
  const invalidate = () => (currentMode === 'bridge' ? bridgeLive : currentMode === 'cobra' ? cobraLive : live)?.invalidate()
  video.addEventListener('resize', invalidate)
  video.addEventListener('stalled', invalidate)
  for (const track of tracks) {
    track.addEventListener('mute', invalidate)
    track.addEventListener('ended', invalidate)
  }
  void lease.ready.then(delegate => {
    if (disposed) return
    onStatus({ message: `Waiting for video · ${delegate}` })
    detection.start({
      video, tracks, getLandmarker: lease.getLandmarker,
      isCameraActive: () => video.srcObject === stream && tracks.some(track => track.readyState === 'live'),
      onPose: pose => {
        // The detector also clears the pose on stalls and when the track stops.
        if (!pose) {
          currentPose = undefined
          renderer.render()
        }
      },
      onInferenceStart: () => {
        const width = video.videoWidth
        const height = video.videoHeight
        const complete = !document.hidden ? measurementLive()?.begin(width, height) : undefined
        return (pose, completedAt) => {
          if (disposed) return
          if (width !== video.videoWidth || height !== video.videoHeight || document.hidden) {
            currentPose = undefined
            invalidate()
            renderer.render()
          } else {
            const frame = complete?.(pose, completedAt)
            // Measurement availability only controls the angle annotations.
            currentPose = pose
            if (pose) renderer.render(pose.landmarks, undefined, undefined, frame)
          }
          onFrame?.(pose, width, height)
        }
      },
      onDiagnostics: diagnostics => {
        const { status } = diagnostics
        if (status !== 'detecting' && status !== 'no-person') invalidate()
        const message = {
          idle: 'Unavailable', waiting: 'Waiting for video', detecting: 'Person detected',
          'no-person': 'No person detected', failed: 'Pose detection failed. Restart the camera to retry.',
        }[status]
        onStatus({ message: status === 'failed' || status === 'idle' ? message : `${message} · ${delegate}`, diagnostics })
      },
    })
  }, () => {
    if (!disposed) onStatus({ message: 'Pose model unavailable. Try the other model or restart the camera.' })
  })

  return {
    configure,
    readStandingTrace() {
      if (currentMode === 'standing' && currentPose) return traceStandingPose(currentPose.landmarks, currentView, video.videoWidth, video.videoHeight)
    },
    dispose() {
      disposed = true
      unsubscribe?.()
      unsubscribeCobra?.()
      unsubscribeBridge?.()
      video.removeEventListener('resize', invalidate)
      video.removeEventListener('stalled', invalidate)
      for (const track of tracks) {
        track.removeEventListener('mute', invalidate)
        track.removeEventListener('ended', invalidate)
      }
      invalidate()
      detection.stop()
      renderer.dispose()
      lease.release()
    },
  }
}
