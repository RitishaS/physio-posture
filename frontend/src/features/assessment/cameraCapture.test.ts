import { afterEach, expect, it, vi } from 'vitest'
import { createCameraCapture } from './cameraCapture'

class VideoTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live'
  stop = vi.fn(() => { this.readyState = 'ended' })
  disconnect() {
    this.readyState = 'ended'
    this.dispatchEvent(new Event('ended'))
  }
}

function makeStream(track = new VideoTrack()) {
  return { track, stream: { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream }
}

function setup() {
  const getUserMedia = vi.fn<MediaDevices['getUserMedia']>()
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
  const video = { srcObject: null } as unknown as HTMLVideoElement
  const onState = vi.fn()
  return { capture: createCameraCapture(video, onState), getUserMedia, video, onState }
}

afterEach(() => vi.unstubAllGlobals())

it('opens video only on Start, prevents duplicate requests, and permits restart after Stop', async () => {
  const { capture, getUserMedia, video, onState } = setup()
  const first = makeStream()
  const second = makeStream()
  getUserMedia.mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream)

  expect(getUserMedia).not.toHaveBeenCalled()
  await Promise.all([capture.start(), capture.start()])
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
    audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 } },
  })
  expect(video.srcObject).toBe(first.stream)
  expect(onState).toHaveBeenLastCalledWith({ status: 'live', stream: first.stream })

  capture.stop()
  expect(first.track.stop).toHaveBeenCalledOnce()
  expect(video.srcObject).toBeNull()
  expect(onState).toHaveBeenLastCalledWith({ status: 'off' })
  await capture.start()
  expect(video.srcObject).toBe(second.stream)
  first.track.disconnect()
  expect(video.srcObject).toBe(second.stream)
  capture.dispose()
  expect(second.track.stop).toHaveBeenCalledOnce()
  expect(video.srcObject).toBeNull()
})

it.each(['stop', 'dispose'] as const)('releases a late stream after %s without attaching it', async action => {
  const { capture, getUserMedia, video, onState } = setup()
  const { stream, track } = makeStream()
  let resolveStream!: (stream: MediaStream) => void
  getUserMedia.mockReturnValue(new Promise<MediaStream>(resolve => { resolveStream = resolve }))
  const pending = capture.start()
  capture[action]()
  await capture.start()
  expect(getUserMedia).toHaveBeenCalledOnce()
  resolveStream(stream)
  await pending
  expect(track.stop).toHaveBeenCalledOnce()
  expect(video.srcObject).toBeNull()
  expect(onState).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'live' }))
  if (action === 'stop') expect(onState).toHaveBeenLastCalledWith({ status: 'off' })
  else expect(onState).toHaveBeenCalledExactlyOnceWith({ status: 'requesting' })
})

it('handles permission denial and unexpected track disconnection with a retryable state', async () => {
  const { capture, getUserMedia, video, onState } = setup()
  const { track, stream } = makeStream()
  getUserMedia.mockRejectedValueOnce(new DOMException('', 'NotAllowedError')).mockResolvedValueOnce(stream)
  await capture.start()
  expect(onState).toHaveBeenLastCalledWith({ status: 'error', message: expect.stringContaining('blocked') })
  await capture.start()
  track.disconnect()
  expect(video.srcObject).toBeNull()
  expect(track.stop).toHaveBeenCalledOnce()
  expect(onState).toHaveBeenLastCalledWith({ status: 'error', message: expect.stringContaining('disconnected') })
})

it('releases a returned stream with no live video track', async () => {
  const { capture, getUserMedia, video, onState } = setup()
  const { track, stream } = makeStream()
  track.readyState = 'ended'
  getUserMedia.mockResolvedValue(stream)
  await capture.start()
  expect(track.stop).toHaveBeenCalledOnce()
  expect(video.srcObject).toBeNull()
  expect(onState).toHaveBeenLastCalledWith({ status: 'error', message: expect.stringContaining('No camera') })
})
