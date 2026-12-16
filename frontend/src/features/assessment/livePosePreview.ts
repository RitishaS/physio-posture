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
  mode: 'standing' | 'sitting' | 'general'; view: View; preferences: AssessmentState['preferences']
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
  let currentView = initialOptions.view
  let currentPose: DetectedPose | undefined

  function configure({ mode, view, preferences }: PosePreviewOptions) {
    if (view !== currentView) {
      currentView = view
      currentPose = undefined
    }
    renderer.setVisualization(mode, poseViews[view])
    renderer.setMirrored(preferences.mirror)
    renderer.setStaticSkeletonVisible(preferences.skeleton)
    renderer.setAllLandmarksVisible(preferences.landmarks)
    renderer.setReferenceLinesVisible(preferences.reference)
    renderer.setDeviationLinesVisible(preferences.deviation)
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
        renderer.render(pose?.landmarks)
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
      if (currentPose) return traceStandingPose(currentPose.landmarks, currentView, video.videoWidth, video.videoHeight)
    },
    dispose() {
      disposed = true
      detection.stop()
      renderer.dispose()
      lease.release()
    },
  }
}
