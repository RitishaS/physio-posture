import { createPoseLandmarkerSession } from '../../../../shared/pose/poseLandmarker'
import { createPoseDetection, type PoseDiagnostics } from '../../../../shared/pose/poseDetection'
import type { PoseModel } from '../../../../shared/pose/poseModels'
import { createSkeletonRenderer } from '../../../../shared/pose/skeletonRenderer'
import type { VisualizationView } from '../../../../shared/pose/postureVisualization'
import type { View } from './assessmentConfig'
import type { AssessmentState } from './assessmentState'
import { traceStandingPose } from './standingTrace'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'

const models = createPoseLandmarkerSession()
const poseViews = { front: 'front', back: 'rear', left: 'left_side', right: 'right_side' } satisfies Record<View, VisualizationView>

export type PosePreviewOptions = {
  mode: 'standing' | 'sitting' | 'general' | 'landmarks'; view: View; preferences: AssessmentState['preferences']
}

export type PosePreviewStatus = { message: string; diagnostics?: PoseDiagnostics }
export type PosePreviewFrame = (pose: DetectedPose | undefined, width: number, height: number) => void

export function startPosePreview(video: HTMLVideoElement, canvas: HTMLCanvasElement, stream: MediaStream,
  model: PoseModel, onStatus: (status: PosePreviewStatus) => void, initialOptions: PosePreviewOptions,
  onFrame?: PosePreviewFrame, staticAngleLabels = false) {
  const tracks = stream.getVideoTracks()
  const renderer = createSkeletonRenderer(canvas, video, {
    bodyGuide: initialOptions.mode === 'standing' || staticAngleLabels, staticAngleLabels,
  })
  const detection = createPoseDetection()
  const lease = models.acquire(model)
  let disposed = false
  let currentMode = initialOptions.mode
  let showPose = true
  let currentView = initialOptions.view
  let currentPose: DetectedPose | undefined

  function configure({ mode, view, preferences }: PosePreviewOptions) {
    if (view !== currentView || mode !== currentMode) {
      renderer.render()
      currentMode = mode
      currentView = view
      currentPose = undefined
    }
    const landmarksOnly = mode === 'landmarks'
    showPose = !landmarksOnly || preferences.landmarks
    if (!showPose) renderer.render()
    renderer.setVisualization(landmarksOnly ? 'general' : mode, poseViews[view])
    renderer.setMirrored(preferences.mirror)
    renderer.setStaticSkeletonVisible(preferences.skeleton)
    renderer.setAllLandmarksVisible(preferences.landmarks)
    renderer.setReferenceLinesVisible(!landmarksOnly && preferences.reference)
    renderer.setDeviationLinesVisible(!landmarksOnly && preferences.deviation)
  }

  configure(initialOptions)
  void lease.ready.then(delegate => {
    if (disposed) return
    onStatus({ message: `Waiting for video · ${delegate}` })
    detection.start({
      video, tracks, getLandmarker: lease.getLandmarker,
      isCameraActive: () => video.srcObject === stream && tracks.some(track => track.readyState === 'live'),
      onPose: pose => {
        currentPose = pose
        renderer.render(showPose ? pose?.landmarks : undefined)
      },
      onInferenceStart: onFrame && (() => pose => onFrame(pose, video.videoWidth, video.videoHeight)),
      onDiagnostics: diagnostics => {
        const { status } = diagnostics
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
      detection.stop()
      renderer.dispose()
      lease.release()
    },
  }
}
