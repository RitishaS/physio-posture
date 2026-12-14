export type CameraState = { status: 'off' | 'requesting' | 'stopping' }
  | { status: 'live'; stream: MediaStream }
  | { status: 'error'; message: string }

function cameraError(error: unknown) {
  switch (error instanceof Error ? error.name : '') {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access was blocked. Allow camera access in your browser and try again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found. Connect or enable a webcam and try again.'
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera could not be opened. Close other apps or tabs using it and try again.'
    default:
      return 'Could not start the camera. Check the connection and try again.'
  }
}

export function createCameraCapture(video: HTMLVideoElement, onState: (state: CameraState) => void) {
  let pending: { canceled: boolean } | undefined
  let release: (() => void) | undefined
  let disposed = false

  function publish(state: CameraState) {
    if (!disposed) onState(state)
  }

  function stop() {
    if (pending) {
      pending.canceled = true
      publish({ status: 'stopping' })
      return
    }
    release?.()
    publish({ status: 'off' })
  }

  return {
    async start() {
      if (disposed || pending || release) return
      if (!navigator.mediaDevices?.getUserMedia) {
        publish({ status: 'error', message: 'Open the assessment on localhost or HTTPS in a browser with webcam access.' })
        return
      }

      const request = { canceled: false }
      pending = request
      publish({ status: 'requesting' })
      let rollback: (() => void) | undefined
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        })
        const stopTracks = () => stream.getTracks().forEach(track => track.stop())
        if (request.canceled) {
          stopTracks()
          return
        }
        rollback = stopTracks
        const tracks = stream.getVideoTracks()
        if (!tracks.some(track => track.readyState === 'live')) throw new DOMException('No live camera track', 'NotFoundError')

        function onEnded() {
          if (release !== detach || tracks.some(track => track.readyState === 'live')) return
          detach()
          publish({ status: 'error', message: 'The camera disconnected. Reconnect it and start the camera again.' })
        }

        function detach() {
          if (release !== detach) return
          release = undefined
          tracks.forEach(track => track.removeEventListener('ended', onEnded))
          stopTracks()
          if (video.srcObject === stream) video.srcObject = null
        }

        rollback = release = detach
        tracks.forEach(track => track.addEventListener('ended', onEnded))
        video.srcObject = stream
        pending = undefined
        publish({ status: 'live', stream })
      } catch (error) {
        rollback?.()
        if (!request.canceled) publish({ status: 'error', message: cameraError(error) })
      } finally {
        if (pending === request) {
          pending = undefined
          if (request.canceled) publish({ status: 'off' })
        }
      }
    },
    stop,
    dispose() {
      disposed = true
      stop()
    },
  }
}
