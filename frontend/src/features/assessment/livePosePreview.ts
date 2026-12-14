import { createPoseLandmarkerSession } from '../../../../poc/src/poseLandmarker'
import { createPoseDetection } from '../../../../poc/src/poseDetection'
import { createSkeletonRenderer } from '../../../../poc/src/skeletonRenderer'
import type { VisualizationView } from '../../../../poc/src/postureVisualization'
import type { View } from './assessmentConfig'
import type { AssessmentState } from './assessmentState'

const models = createPoseLandmarkerSession()
const poseViews = { front: 'front', back: 'rear', left: 'left_side', right: 'right_side' } satisfies Record<View, VisualizationView>

export type PosePreviewOptions = {
  mode: 'standing' | 'sitting'; view: View; preferences: AssessmentState['preferences']
}

export function startPosePreview(video: HTMLVideoElement, canvas: HTMLCanvasElement, stream: MediaStream,
  onStatus: (text: string) => void, initialOptions: PosePreviewOptions) {
  const tracks = stream.getVideoTracks()
  const renderer = createSkeletonRenderer(canvas, video)
  const detection = createPoseDetection()
  const lease = models.acquire()
  let disposed = false

  function configure({ mode, view, preferences }: PosePreviewOptions) {
    renderer.setVisualization(mode, poseViews[view])
    renderer.setMirrored(preferences.mirror)
    renderer.setStaticSkeletonVisible(preferences.skeleton)
    renderer.setReferenceLinesVisible(preferences.reference)
    renderer.setDeviationLinesVisible(preferences.deviation)
  }

  configure(initialOptions)
  void lease.ready.then(delegate => {
    if (disposed) return
    onStatus(`Waiting for video · ${delegate}`)
    detection.start({
      video, tracks, getLandmarker: lease.getLandmarker,
      isCameraActive: () => video.srcObject === stream && tracks.some(track => track.readyState === 'live'),
      onLandmarks: landmarks => renderer.render(landmarks),
      onDiagnostics: ({ status }) => {
        const message = {
          idle: 'Unavailable', waiting: 'Waiting for video', detecting: 'Person detected',
          'no-person': 'No person detected', failed: 'Pose detection failed. Restart the camera to retry.',
        }[status]
        onStatus(status === 'failed' || status === 'idle' ? message : `${message} · ${delegate}`)
      },
    })
  }, () => {
    if (!disposed) onStatus('Pose model unavailable. Check the local model files and restart the camera.')
  })

  return {
    configure,
    dispose() {
      disposed = true
      detection.stop()
      renderer.dispose()
      lease.release()
    },
  }
}
