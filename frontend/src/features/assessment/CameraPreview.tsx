import { useEffect, useRef, useState } from 'react'
import { views } from './assessmentConfig'
import { createCameraCapture } from './cameraCapture'
import type { CameraState } from './cameraCapture'
import type { PosePreviewOptions, startPosePreview } from './livePosePreview'

const cameraLabels = { off: 'Off', requesting: 'Requesting access', stopping: 'Waiting for the camera request to finish',
  live: 'Live', error: 'Unavailable' }

export default function CameraPreview({ mode, view, preferences, enabled }: PosePreviewOptions & { enabled: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const capture = useRef<ReturnType<typeof createCameraCapture> | undefined>(undefined)
  const preview = useRef<ReturnType<typeof startPosePreview> | undefined>(undefined)
  const options = useRef({ mode, view, preferences })
  const [camera, setCamera] = useState<CameraState>({ status: 'off' })
  const [poseStatus, setPoseStatus] = useState('Loading local pose model')

  useEffect(() => {
    const source = video.current
    if (!source) return
    const session = createCameraCapture(source, next => {
      if (next.status === 'live') setPoseStatus('Loading local pose model')
      setCamera(next)
    })
    capture.current = session
    window.addEventListener('pagehide', session.stop)
    return () => {
      window.removeEventListener('pagehide', session.stop)
      session.dispose()
      capture.current = undefined
    }
  }, [])

  useEffect(() => {
    options.current = { mode, view, preferences }
    preview.current?.configure(options.current)
  }, [mode, view, preferences])

  useEffect(() => {
    const source = video.current
    const overlay = canvas.current
    if (camera.status !== 'live' || !source || !overlay) return
    let active = true
    void import('./livePosePreview').then(({ startPosePreview }) => {
      if (active) preview.current = startPosePreview(source, overlay, camera.stream, setPoseStatus, options.current)
    }).catch(() => {
      if (active) setPoseStatus('Pose overlay unavailable. Restart the camera to retry.')
    })
    return () => {
      active = false
      preview.current?.dispose()
      preview.current = undefined
    }
  }, [camera])

  const live = camera.status === 'live'
  const canStart = enabled && (camera.status === 'off' || camera.status === 'error')
  return <section className="camera-area" aria-label="Camera preview">
    <div className="camera-surface">
      <video ref={video} className={preferences.mirror ? 'camera-mirrored' : undefined} aria-label="Local camera feed"
        hidden={!live} muted autoPlay playsInline />
      <canvas ref={canvas} hidden={!live} aria-hidden="true" />
      <span>{views[view]} view</span>
      {!live && <>
        <svg width="36" height="36" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 3l18 18M8 5h6a2 2 0 0 1 2 2v3l5-3v10l-3-2M15 18H5a2 2 0 0 1-2-2V7" />
        </svg>
        <h2>{camera.status === 'requesting' ? 'Requesting camera access' : 'Camera off'}</h2>
      </>}
    </div>
    <div className="assessment-row">
      <div className="assessment-buttons">
        <button type="button" disabled={!canStart} aria-describedby="camera-help"
          onClick={() => void capture.current?.start()}>Start Camera</button>
        <button type="button" disabled={!live && camera.status !== 'requesting'}
          onClick={() => capture.current?.stop()}>Stop Camera</button>
      </div>
      <p role="status">Camera: {cameraLabels[camera.status]} · Pose detection: {live ? poseStatus : 'Unavailable'}</p>
    </div>
    <p id="camera-help">{enabled ? 'For consenting non-patient testing. Video stays in this browser.' : 'Select a demo patient to start the camera preview.'}</p>
    {camera.status === 'error' && <p role="alert">{camera.message}</p>}
  </section>
}
