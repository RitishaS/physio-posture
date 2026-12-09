import { useEffect, useRef, useState } from 'react'
import './App.css'

const cameraStatus = {
  off: 'Camera is off.',
  starting: 'Waiting for camera access…',
  stopping: 'Camera start canceled. If the browser still shows a permission prompt, dismiss it to try again.',
  live: 'Camera is live.',
  error: 'Camera could not start.',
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

function App() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const requestRef = useRef<{ canceled: boolean } | null>(null)
  const [status, setStatus] = useState<keyof typeof cameraStatus>('off')
  const [error, setError] = useState('')

  useEffect(() => {
    const video = videoRef.current

    return () => {
      // A permission prompt can outlive the page. Invalidate its request so
      // any stream it returns is immediately released.
      requestRef.current = null

      if (streamRef.current) {
        stopTracks(streamRef.current)
        streamRef.current = null
      }

      if (video) video.srcObject = null
    }
  }, [])

  async function startCamera() {
    const video = videoRef.current
    if (!video || requestRef.current || streamRef.current) return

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

      video.srcObject = stream
      streamRef.current = stream
      setStatus('live')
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
    if (requestRef.current) {
      // Browsers control the permission prompt. Wait for it to settle before
      // allowing another request, even though this one has been canceled.
      requestRef.current.canceled = true
      setStatus('stopping')
      return
    }

    if (streamRef.current) {
      stopTracks(streamRef.current)
      streamRef.current = null
    }

    if (videoRef.current) videoRef.current.srcObject = null
    setStatus('off')
  }

  return (
    <main className="camera-page">
      <h1>AI Physiotherapy — Proof of Concept</h1>

      <div className="camera-preview">
        <video ref={videoRef} autoPlay playsInline muted aria-label="Live camera preview" />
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
    </main>
  )
}

export default App
