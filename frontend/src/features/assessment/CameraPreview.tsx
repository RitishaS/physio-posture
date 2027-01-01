import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { defaultPoseModel, poseModels, type PoseModel } from '../../../../shared/pose/poseModels'
import { views, type View } from './assessmentConfig'
import { createCameraCapture } from './cameraCapture'
import type { CameraState } from './cameraCapture'
import type { PosePreviewFrame, PosePreviewOptions, PosePreviewStatus, startPosePreview } from './livePosePreview'
import type { StandingTrace } from './standingTrace'
import type { StandingLive } from './standingLive'
import type { CobraLive } from './cobraLive'
import type { BridgeLive } from './bridgeLive'

const cameraLabels = { off: 'Off', requesting: 'Requesting access', stopping: 'Waiting for the camera request to finish',
  live: 'Live', error: 'Unavailable' }
const loadingPose = { message: 'Loading local pose model' }

export default function CameraPreview({
  mode, view, preferences, enabled, authorizeStart, help, onCompare, onCameraState, onPoseStatus, onFrame, viewLabel,
  lockModel = false, staticAngleLabels = false, standingLive, cobraLive, bridgeLive, selectedAngles,
}:
  PosePreviewOptions & {
    enabled: boolean; authorizeStart?: (signal: AbortSignal) => Promise<boolean>; help?: string
    onCompare?: (view: View, trace: StandingTrace) => void
    onCameraState?: (state: CameraState) => void
    onPoseStatus?: (status: PosePreviewStatus) => void
    onFrame?: PosePreviewFrame
    standingLive?: StandingLive
    cobraLive?: CobraLive
    bridgeLive?: BridgeLive
    viewLabel?: string
    lockModel?: boolean
    staticAngleLabels?: boolean
  }) {
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const capture = useRef<ReturnType<typeof createCameraCapture> | undefined>(undefined)
  const preview = useRef<ReturnType<typeof startPosePreview> | undefined>(undefined)
  const options = useRef({ mode, view, preferences, selectedAngles })
  const [camera, setCamera] = useState<CameraState>({ status: 'off' })
  const [model, setModel] = useState(defaultPoseModel)
  const [poseStatus, setPoseStatus] = useState<PosePreviewStatus>(loadingPose)
  const [authorizing, setAuthorizing] = useState(false)
  const [traceErrorView, setTraceErrorView] = useState<View>()
  const approval = useRef<AbortController | undefined>(undefined)

  useEffect(() => {
    const source = video.current
    if (!source) return
    const session = createCameraCapture(source, next => {
      if (next.status === 'live') {
        setPoseStatus(loadingPose)
        setTraceErrorView(undefined)
      }
      setCamera(next)
    })
    capture.current = session
    window.addEventListener('pagehide', session.stop)
    return () => {
      window.removeEventListener('pagehide', session.stop)
      approval.current?.abort()
      session.dispose()
      capture.current = undefined
    }
  }, [])

  useLayoutEffect(() => {
    options.current = { mode, view, preferences, selectedAngles }
    preview.current?.configure(options.current)
  }, [mode, view, preferences, selectedAngles])

  useEffect(() => {
    const source = video.current
    const overlay = canvas.current
    if (camera.status !== 'live' || !source || !overlay) return
    let active = true
    void import('./livePosePreview').then(({ startPosePreview }) => {
      if (active) preview.current = startPosePreview(source, overlay, camera.stream, model, setPoseStatus,
        options.current, onFrame, staticAngleLabels, standingLive, cobraLive, bridgeLive)
    }).catch(() => {
      if (active) setPoseStatus({ message: 'Pose overlay unavailable. Reload the page and start the camera again.' })
    })
    return () => {
      active = false
      preview.current?.dispose()
      preview.current = undefined
    }
  }, [camera, model, onFrame, staticAngleLabels, standingLive, cobraLive, bridgeLive])

  const live = camera.status === 'live'
  const diagnostics = live ? poseStatus.diagnostics : undefined
  const latency = diagnostics?.inference?.meanMs
  const canStart = enabled && !authorizing && (camera.status === 'off' || camera.status === 'error')
  useEffect(() => onCameraState?.(camera), [camera, onCameraState])
  useEffect(() => onPoseStatus?.(poseStatus), [poseStatus, onPoseStatus])
  async function start() {
    const current = capture.current
    if (!canStart || !current || approval.current) return
    if (!authorizeStart) {
      await current.start()
      return
    }
    const check = new AbortController()
    approval.current = check
    setAuthorizing(true)
    try {
      if (await authorizeStart(check.signal) && !check.signal.aborted && capture.current === current) {
        await current.start()
      }
    } finally {
      approval.current = undefined
      if (capture.current === current) setAuthorizing(false)
    }
  }
  const measurementExecution = mode === 'bridge' ? !!bridgeLive : mode === 'cobra' ? !!cobraLive : mode === 'standing' && !!standingLive
  const measurementLive = mode === 'bridge' ? bridgeLive : mode === 'cobra' ? cobraLive : standingLive
  const caption = viewLabel ?? `${views[view]} view`
  return <section className="camera-area" aria-label="Camera preview">
    {measurementExecution && <div className="standing-camera-caption">
      {caption}{live && !!selectedAngles?.length && ' · Current frame'}
    </div>}
    <div className="camera-surface">
      <video ref={video} className={preferences.mirror ? 'camera-mirrored' : undefined} aria-label="Local camera feed"
        hidden={!live} muted autoPlay playsInline />
      <canvas ref={canvas} hidden={!live} aria-hidden="true" />
      {!measurementExecution && <span>{caption}</span>}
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
          onClick={() => void start()}>{authorizing ? 'Opening camera…' : 'Start Camera'}</button>
        <button type="button" disabled={!live && camera.status !== 'requesting'}
          onClick={() => capture.current?.stop()}>Stop Camera</button>
      </div>
      <label className="pose-model-control">
        Pose model
        <select name="poseModel" value={model} disabled={!enabled || lockModel} onChange={event => {
          measurementLive?.invalidate()
          setPoseStatus(loadingPose)
          setModel(event.currentTarget.value as PoseModel)
        }}>
          {Object.entries(poseModels).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
    </div>
    <p role="status">Camera: {cameraLabels[camera.status]} · Pose detection: {live ? poseStatus.message : 'Unavailable'}</p>
    <dl className="pose-diagnostics" aria-label="Pose detection diagnostics">
      <div><dt>Landmarks</dt><dd>{diagnostics?.landmarkCount ?? '—'}</dd></div>
      <div><dt>Detection FPS</dt><dd>{diagnostics?.fps ? diagnostics.fps.toFixed(1) : '—'}</dd></div>
      <div><dt>Mean inference time</dt><dd>{latency === undefined ? '—' : `${latency.toFixed(1)} ms`}</dd></div>
    </dl>
    <p id="camera-help">{help ?? 'Video stays in this browser.'}</p>
    {camera.status === 'error' && <p role="alert">{camera.message}</p>}
    {onCompare && <div className="standing-capture">
      <div className="assessment-buttons"><button type="button" disabled={!live || !diagnostics?.personDetected} onClick={() => {
        const trace = preview.current?.readStandingTrace()
        if (!trace) {
          setTraceErrorView(view)
          return
        }
        setTraceErrorView(undefined)
        onCompare(view, trace)
      }}>Set as previous pose</button></div>
      <p>Captures a pose trace for this session.</p>
      {live && traceErrorView === view && <p role="alert">Keep your shoulders and ankles in frame, then try again.</p>}
    </div>}
  </section>
}
