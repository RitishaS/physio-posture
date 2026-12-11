import { useEffect, useRef, useState } from 'react'
import { createPoseLandmarkerSession, defaultPoseModel, poseModels } from './poseLandmarker'
import type { PoseModel } from './poseLandmarker'
import { createPoseDetection, idlePoseDiagnostics } from './poseDetection'
import { createSkeletonRenderer } from './skeletonRenderer'
import {
  createJointMeasurementStream, defaultMeasurementMethod, measuredJoints,
} from './jointMeasurements'
import type { MeasurementMethod, measureJointAngles } from './jointMeasurements'
import { defaultMeasurementVisibility } from './measurementQuality'
import { cameraViews, createTrialRecorder, downloadTrialCsv, movementCases, testIds } from './trialRecorder'
import type { TrialMetadata } from './trialRecorder'
import './App.css'

type ModelState =
  | { status: 'Not initialized' | 'Loading model' }
  | { status: 'Model ready'; delegate: 'GPU' | 'CPU' }
  | { status: 'Initialization failed'; error: string }

const cameraStatus = {
  off: 'Camera is off.',
  starting: 'Waiting for camera access…',
  stopping: 'Camera start canceled. If the browser still shows a permission prompt, dismiss it to try again.',
  live: 'Camera is live.',
  error: 'Camera could not start.',
}

const detectionStatus = {
  idle: 'Idle / waiting for camera and model',
  waiting: 'Waiting for video frames',
  detecting: 'Detecting pose',
  'no-person': 'No person detected',
  failed: 'Detection failed. Stop and restart the camera to try again.',
}

const angleUnavailableReasons = {
  'missing-landmark': 'Joint landmark missing',
  'non-finite-coordinate': 'Invalid landmark coordinates',
  'invalid-image-dimensions': 'Image dimensions unavailable',
  'degenerate-vector': 'Joint segment too short to measure',
  'non-finite-calculation': 'Angle calculation unavailable',
  'missing-world-landmarks': 'World landmarks unavailable',
  'invalid-visibility-threshold': 'Invalid measurement visibility threshold',
  'missing-image-landmark': 'Corresponding image landmark missing',
  'missing-image-coordinate': 'Image landmark coordinate missing',
  'non-finite-image-coordinate': 'Invalid image landmark coordinates',
  'image-landmark-out-of-frame': 'Required image landmark out of frame',
  'missing-visibility': 'Required landmark visibility missing',
  'non-finite-visibility': 'Invalid landmark visibility',
  'visibility-out-of-range': 'Landmark visibility outside 0–1',
  'visibility-below-threshold': 'Required landmark below the visibility threshold',
}

const waitingForAngleReasons = {
  idle: 'Waiting for camera',
  waiting: 'Waiting for a fresh pose',
  detecting: 'Waiting for a fresh pose',
  'no-person': 'No person detected',
  failed: 'Pose detection failed',
}

function getCameraError(error: unknown) {
  const name = error instanceof Error ? error.name : ''

  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access was blocked. Allow camera access in your browser settings and try again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No available camera was found. Connect or enable a webcam and try again.'
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera could not be opened. Close other apps or tabs that may be using it and try again.'
    default:
      return 'Something went wrong while opening the camera. Check that it is connected and try again.'
  }
}

function stopTracks(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop())
}

const modelSession = createPoseLandmarkerSession()
const emptyTrialMetadata: TrialMetadata = {
  trialId: '', testId: '', volunteerCode: '', movementCase: '', cameraView: '',
}
const trialStopLabels = {
  manual: 'Manual stop',
  camera_stopped: 'Camera stopped',
  camera_disconnected: 'Camera disconnected',
  configuration_changed: 'Configuration changed',
  inference_error: 'Inference failed',
  duration_limit: 'Duration limit reached',
  row_limit: 'Row limit reached',
  unmount: 'Page closed',
}

function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<ReturnType<typeof createSkeletonRenderer> | null>(null)
  const cameraRef = useRef<{ stream: MediaStream; release: () => void } | null>(null)
  const requestRef = useRef<{ canceled: boolean } | null>(null)
  const [status, setStatus] = useState<keyof typeof cameraStatus>('off')
  const [error, setError] = useState('')
  const [model, setModel] = useState<ModelState>({ status: 'Not initialized' })
  const [modelSelection, setModelSelection] = useState<{ variant: PoseModel }>({ variant: defaultPoseModel })
  const modelLeaseRef = useRef<ReturnType<typeof modelSession.acquire> | null>(null)
  const [poseDetection] = useState(createPoseDetection)
  const [diagnostics, setDiagnostics] = useState(idlePoseDiagnostics)
  const [measurementMethod, setMeasurementMethod] = useState<MeasurementMethod>(defaultMeasurementMethod)
  const [measurements, setMeasurements] = useState<Readonly<ReturnType<typeof measureJointAngles>>>()
  const [measurementStream] = useState(() => createJointMeasurementStream(setMeasurements))
  const [trialMetadata, setTrialMetadata] = useState(emptyTrialMetadata)
  const [trialError, setTrialError] = useState('')
  const [, setTrialRefresh] = useState(0)
  const refreshTrial = () => setTrialRefresh((revision) => revision + 1)
  const [recorder] = useState(() => createTrialRecorder(undefined, refreshTrial))
  const trial = recorder.snapshot()
  const recording = trial.status === 'recording'

  useEffect(() => {
    if (!recording) return
    const timer = setInterval(refreshTrial, 250)
    return () => clearInterval(timer)
  }, [recording])

  function stopTrial(reason: Parameters<typeof recorder.stop>[0]) {
    if (!recorder.activeToken()) return
    recorder.stop(reason)
    refreshTrial()
  }

  useEffect(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return

    const renderer = createSkeletonRenderer(canvas, video)
    rendererRef.current = renderer
    return () => {
      rendererRef.current = null
      renderer.dispose()
    }
  }, [])

  useEffect(() => {
    setModel({ status: 'Loading model' })
    const lease = modelSession.acquire(modelSelection.variant)
    modelLeaseRef.current = lease
    void lease.ready.then(
      (delegate) => {
        if (modelLeaseRef.current === lease && lease.getLandmarker()) setModel({ status: 'Model ready', delegate })
      },
      (error: unknown) => {
        if (modelLeaseRef.current === lease) {
          setModel({
            status: 'Initialization failed',
            error: error instanceof Error ? error.message : String(error),
          })
        }
      },
    )

    return () => {
      measurementStream.clear(false)
      poseDetection.stop()
      if (modelLeaseRef.current === lease) modelLeaseRef.current = null
      lease.release()
    }
  }, [measurementStream, modelSelection, poseDetection])

  useEffect(() => {
    const video = videoRef.current
    const camera = cameraRef.current
    const lease = modelLeaseRef.current
    if (status !== 'live' || model.status !== 'Model ready' || !video || !camera || !lease) return

    const { stream } = camera
    const tracks = stream.getVideoTracks()
    const isCameraActive = () => (
      cameraRef.current === camera && video.srcObject === stream &&
      tracks.some((track) => track.readyState === 'live')
    )
    const handleVideoEmptied = () => {
      if (!isCameraActive()) stopTrial('camera_disconnected')
      measurementStream.clear()
    }

    video.addEventListener('emptied', handleVideoEmptied)
    poseDetection.start({
      video,
      getLandmarker: lease.getLandmarker,
      isCameraActive,
      onDiagnostics: setDiagnostics,
      onLandmarks: rendererRef.current?.render,
      onPose: (pose) => { if (!pose) measurementStream.clear() },
      onInferenceStart: () => {
        const token = recorder.activeToken()
        return (pose, completedAt, duration) => {
          const fresh = pose && measurementStream.acceptPose(pose, video.videoWidth, video.videoHeight)
          if (token) recorder.record(token, completedAt, duration, fresh)
        }
      },
      onInterrupted: stopTrial,
    })

    return () => {
      poseDetection.stop()
      video.removeEventListener('emptied', handleVideoEmptied)
    }
  }, [status, model.status, modelSelection, poseDetection, measurementStream, recorder])

  useEffect(() => {
    return () => {
      recorder.stop('unmount')
      recorder.clear()
      // A permission prompt can outlive the page. Invalidate its request so
      // any stream it returns is immediately released.
      requestRef.current = null

      cameraRef.current?.release()
    }
  }, [recorder])

  async function startCamera() {
    const video = videoRef.current
    if (!video || requestRef.current || cameraRef.current) return

    setError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error')
      setError('Camera access is unavailable here. Open this page on localhost or HTTPS in a browser that supports webcams.')
      return
    }

    // Set the guard immediately, even before React updates the buttons.
    const request = { canceled: false }
    requestRef.current = request
    setStatus('starting')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })

      if (request.canceled || requestRef.current !== request) {
        stopTracks(stream)
        return
      }

      const tracks = stream.getVideoTracks()
      const camera = {
        stream,
        release() {
          if (cameraRef.current !== camera) return
          cameraRef.current = null
          tracks.forEach((track) => track.removeEventListener('ended', handleTrackEnded))
          stopTracks(stream)
          if (video.srcObject === stream) video.srcObject = null
        },
      }
      function handleTrackEnded() {
        if (cameraRef.current !== camera || tracks.some((track) => track.readyState === 'live')) return
        stopTrial('camera_disconnected')
        poseDetection.stop()
        measurementStream.clear()
        setDiagnostics(idlePoseDiagnostics)
        camera.release()
        setStatus('off')
        setError('The camera disconnected. Reconnect it and select Start Camera to try again.')
      }

      cameraRef.current = camera
      tracks.forEach((track) => track.addEventListener('ended', handleTrackEnded))
      video.srcObject = stream
      setStatus('live')
      handleTrackEnded()
    } catch (cameraError) {
      if (requestRef.current !== request || request.canceled) return

      setStatus('error')
      setError(getCameraError(cameraError))
    } finally {
      if (requestRef.current === request) {
        requestRef.current = null
        if (request.canceled) setStatus('off')
      }
    }
  }

  function stopCamera() {
    stopTrial('camera_stopped')
    poseDetection.stop()
    setDiagnostics(idlePoseDiagnostics)

    if (requestRef.current) {
      // Browsers control the permission prompt. Wait for it to settle before
      // allowing another request, even though this one has been canceled.
      requestRef.current.canceled = true
      setStatus('stopping')
      return
    }

    cameraRef.current?.release()
    setStatus('off')
  }

  function changeMeasurementMethod(next: string) {
    if (next !== 'image' && next !== 'world') return
    if (next === measurementMethod) return
    stopTrial('configuration_changed')
    measurementStream.selectMethod(next)
    setMeasurementMethod(next)
  }

  function changePoseModel(variant: string) {
    if (variant !== 'full' && variant !== 'lite') return
    stopTrial('configuration_changed')
    poseDetection.stop()
    measurementStream.clear()
    setDiagnostics(idlePoseDiagnostics)
    modelLeaseRef.current?.release()
    modelLeaseRef.current = null
    setModel({ status: 'Loading model' })
    setModelSelection({ variant })
  }

  function startTrial() {
    const stream = cameraRef.current?.stream
    const cameraActive = status === 'live' && !!stream && videoRef.current?.srcObject === stream
      && stream.getVideoTracks().some((track) => track.readyState === 'live')
    const configuration = model.status === 'Model ready' && modelLeaseRef.current?.getLandmarker()
      ? { model: modelSelection.variant, delegate: model.delegate, method: measurementMethod }
      : undefined
    setTrialError(recorder.start(trialMetadata, configuration, cameraActive) ?? '')
    refreshTrial()
  }

  function clearTrial() {
    if (recorder.activeToken()) return
    recorder.clear()
    setTrialMetadata(emptyTrialMetadata)
    setTrialError('')
    refreshTrial()
  }

  function exportTrial() {
    const file = recorder.exportCsv()
    if (file) downloadTrialCsv(file)
  }

  const waitingForMeasurement = model.status === 'Model ready'
    ? waitingForAngleReasons[diagnostics.status]
    : 'Pose model unavailable'

  return (
    <main className="camera-page">
      <h1>AI Physiotherapy — Proof of Concept</h1>

      <div className="camera-preview">
        <video ref={videoRef} autoPlay playsInline muted aria-label="Live camera preview" />
        <canvas ref={canvasRef} aria-hidden="true" />
      </div>

      <div className="camera-controls">
        <button type="button" onClick={startCamera} disabled={status !== 'off' && status !== 'error'}>
          Start Camera
        </button>
        <button type="button" onClick={stopCamera} disabled={status !== 'starting' && status !== 'live'}>
          Stop Camera
        </button>
      </div>

      <p className="camera-status" role="status">{cameraStatus[status]}</p>
      {error && <p className="camera-error" role="alert">{error}</p>}
      <label className="pose-model-selector">
        Pose model
        <select value={modelSelection.variant} onChange={(event) => changePoseModel(event.target.value)}>
          <option value="full">{poseModels.full.label}</option>
          <option value="lite">{poseModels.lite.label}</option>
        </select>
      </label>
      <p className="camera-status" role="status">
        {model.status}{model.status === 'Model ready' && ` (${model.delegate})`}
        {' · '}{poseModels[modelSelection.variant].label}
      </p>
      {model.status === 'Initialization failed' && (
        <p className="camera-error" role="alert">{model.error}</p>
      )}
      <section aria-label="Pose detection diagnostics">
        <p className="camera-status" role="status">
          {diagnostics.status === 'idle' && model.status === 'Model ready'
            ? 'Waiting for camera'
            : detectionStatus[diagnostics.status]}
        </p>
        <p className="camera-status">
          Person detected: {diagnostics.status === 'detecting' ? 'Yes' : diagnostics.status === 'no-person' ? 'No' : '—'}
          {' · '}Landmarks: {diagnostics.landmarkCount}
        </p>
      </section>
      <section className="trial-recording" aria-labelledby="trial-recording-heading">
        <h2 id="trial-recording-heading">Trial recording</h2>
        <p>Use assigned pseudonymous codes. Movement and view codes are provisional testing metadata.</p>
        <fieldset disabled={trial.status !== 'idle'} className="trial-metadata">
          <legend>Trial metadata</legend>
          <label>Trial ID
            <input name="trialId" value={trialMetadata.trialId} placeholder="T001" maxLength={11}
              onChange={(event) => setTrialMetadata({ ...trialMetadata, trialId: event.target.value })} />
          </label>
          <label>Volunteer code
            <input name="volunteerCode" value={trialMetadata.volunteerCode} placeholder="V001" maxLength={11}
              onChange={(event) => setTrialMetadata({ ...trialMetadata, volunteerCode: event.target.value })} />
          </label>
          {([
            ['testId', 'Test ID', testIds],
            ['movementCase', 'Movement case', movementCases],
            ['cameraView', 'Camera view', cameraViews],
          ] as const).map(([key, label, options]) => (
            <label key={key}>{label}
              <select name={key} value={trialMetadata[key]}
                onChange={(event) => setTrialMetadata({ ...trialMetadata, [key]: event.target.value })}>
                <option value="">Select</option>
                {options.map((code) => <option key={code} value={code}>{code.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
          ))}
        </fieldset>
        <div className="camera-controls">
          <button type="button" onClick={startTrial}
            disabled={trial.status !== 'idle' || status !== 'live' || model.status !== 'Model ready'
              || diagnostics.status === 'failed'}>Start Recording</button>
          <button type="button" onClick={() => stopTrial('manual')} disabled={!recording}>Stop Recording</button>
          <button type="button" onClick={exportTrial}
            disabled={trial.status !== 'stopped' || !trial.frameCount}>Export CSV</button>
          <button type="button" onClick={clearTrial} disabled={trial.status !== 'stopped'}>Clear Trial</button>
        </div>
        {trialError && <p className="camera-error" role="alert">{trialError}</p>}
        <p role="status">{recording ? 'Recording' : trial.stopReason ? trialStopLabels[trial.stopReason] : 'Ready to record'}</p>
        <dl className="inference-performance-grid">
          <div><dt>Elapsed duration</dt><dd>{(trial.elapsedMs / 1000).toFixed(1)} s</dd></div>
          <div><dt>Completed inferences</dt><dd>{trial.frameCount}</dd></div>
          <div><dt>Recorded rows</dt><dd>{trial.rowCount}</dd></div>
        </dl>
      </section>
      <section aria-labelledby="inference-performance-heading" className="inference-performance">
        <h2 id="inference-performance-heading">Inference performance</h2>
        <dl className="inference-performance-grid">
          <div><dt>Completed calls</dt><dd>{diagnostics.inference?.completedCount ?? '—'}</dd></div>
          <div><dt>Detection FPS</dt><dd>{diagnostics.fps > 0 ? diagnostics.fps.toFixed(1) : '—'}</dd></div>
          <div><dt>Latency samples</dt><dd>{diagnostics.inference?.sampleCount ?? '—'}</dd></div>
          <div><dt>Mean latency</dt><dd>{diagnostics.inference ? `${diagnostics.inference.meanMs.toFixed(2)} ms` : '—'}</dd></div>
          <div><dt>Median latency</dt><dd>{diagnostics.inference ? `${diagnostics.inference.medianMs.toFixed(2)} ms` : '—'}</dd></div>
          <div><dt>P95 latency</dt><dd>{diagnostics.inference ? `${diagnostics.inference.p95Ms.toFixed(2)} ms` : '—'}</dd></div>
        </dl>
      </section>
      <section className="joint-measurements" aria-labelledby="joint-measurements-heading">
        <h2 id="joint-measurements-heading">Geometric included angles</h2>
        <p>
          Experimental measurements without clinical range-of-motion validation.
          {' '}Provisional minimum landmark visibility for measurements is {defaultMeasurementVisibility.toFixed(2)}.
        </p>
        <label>
          Measurement method
          <select name="measurementMethod" value={measurementMethod} onChange={(event) => changeMeasurementMethod(event.target.value)}>
            <option value="image">2D Image</option>
            <option value="world">3D World</option>
          </select>
        </label>
        <dl className="joint-measurements-grid">
          {measuredJoints.map(({ key, label }, index) => {
            const measurement = measurements?.[index]
            const minimumVisibility = measurement?.quality.minimumVisibility
            return (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  {measurement?.status === 'available' ? (
                    <span>{measurement.degrees.toFixed(1)}°</span>
                  ) : (
                    <><span>—</span><small>{measurement ? angleUnavailableReasons[measurement.reason] : waitingForMeasurement}</small></>
                  )}
                  {minimumVisibility !== undefined && (
                    <small>Minimum landmark visibility {minimumVisibility.toFixed(2)}</small>
                  )}
                </dd>
              </div>
            )
          })}
        </dl>
      </section>
    </main>
  )
}

export default App
