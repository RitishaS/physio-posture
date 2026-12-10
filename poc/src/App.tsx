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
    const handleVideoEmptied = () => measurementStream.clear()

    video.addEventListener('emptied', handleVideoEmptied)
    poseDetection.start({
      video,
      getLandmarker: lease.getLandmarker,
      isCameraActive,
      onDiagnostics: setDiagnostics,
      onLandmarks: rendererRef.current?.render,
      onPose: (pose) => measurementStream.acceptPose(pose, video.videoWidth, video.videoHeight),
    })

    return () => {
      poseDetection.stop()
      video.removeEventListener('emptied', handleVideoEmptied)
    }
  }, [status, model.status, modelSelection, poseDetection, measurementStream])

  useEffect(() => {
    return () => {
      // A permission prompt can outlive the page. Invalidate its request so
      // any stream it returns is immediately released.
      requestRef.current = null

      cameraRef.current?.release()
    }
  }, [])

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
    measurementStream.selectMethod(next)
    setMeasurementMethod(next)
  }

  function changePoseModel(variant: string) {
    if (variant !== 'full' && variant !== 'lite') return
    poseDetection.stop()
    measurementStream.clear()
    setDiagnostics(idlePoseDiagnostics)
    modelLeaseRef.current?.release()
    modelLeaseRef.current = null
    setModel({ status: 'Loading model' })
    setModelSelection({ variant })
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
          <select value={measurementMethod} onChange={(event) => changeMeasurementMethod(event.target.value)}>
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
