import { afterEach, describe, expect, it, vi } from 'vitest'
import { createJointMeasurementStream, measureJointAngles, measuredJoints } from '../../shared/pose/jointMeasurements'
import { createPoseDetection } from '../../shared/pose/poseDetection'
import type { DetectedPose } from '../../shared/pose/poseDetection'

const passed = { status: 'passed', minimumVisibility: 0.9 }
const missing = {
  status: 'unavailable', reason: 'missing-image-landmark',
  quality: { status: 'failed', minimumVisibility: undefined, reason: 'missing-image-landmark' },
}

function point(x: number, y: number, z = 0, visibility = 0.9) {
  return Object.freeze({ x, y, z, visibility })
}

function poseWithShoulders(): DetectedPose {
  const landmarks: DetectedPose['landmarks'] = []
  landmarks[23] = point(0.75, 0.25)
  landmarks[11] = point(0.25, 0.25)
  landmarks[13] = point(0.75, 0.75)
  landmarks[24] = point(0.75, 0.25)
  landmarks[12] = point(0.25, 0.25)
  landmarks[14] = point(0.25, 0.75)
  const worldLandmarks: NonNullable<DetectedPose['worldLandmarks']> = []
  worldLandmarks[23] = point(1, 0, 1)
  worldLandmarks[11] = point(0, 0)
  worldLandmarks[13] = point(1, 0, -1)
  return { landmarks, worldLandmarks }
}

afterEach(() => vi.useRealTimers())

describe('Geometric joint measurements', () => {
  it.each([
    ['leftShoulder', 23, 11, 13],
    ['rightShoulder', 24, 12, 14],
    ['leftElbow', 11, 13, 15],
    ['rightElbow', 12, 14, 16],
    ['leftKnee', 23, 25, 27],
    ['rightKnee', 24, 26, 28],
  ] as const)('extracts the %s triplet in anatomical order', (key, a, b, c) => {
    const landmarks: DetectedPose['landmarks'] = []
    landmarks[a] = point(1, 0)
    landmarks[b] = point(0, 0)
    landmarks[c] = point(0, 1)
    const measurements = measureJointAngles({ landmarks, worldLandmarks: landmarks }, 'world', 1, 1)
    expect(measurements).toEqual(measuredJoints.map((joint) =>
      joint.key === key ? { status: 'available', degrees: 90, quality: passed } : missing,
    ))
  })

  it('uses image aspect ratio, selects 3D explicitly and preserves input data and full precision', () => {
    const pose = poseWithShoulders()
    Object.freeze(pose.landmarks)
    Object.freeze(pose.worldLandmarks)
    Object.freeze(pose)
    const image = measureJointAngles(pose, 'image', 1600, 800)
    expect(image[0]).toEqual({ status: 'available', degrees: expect.closeTo(26.565051177, 8), quality: passed })
    expect(image[1]).toEqual({ status: 'available', degrees: 90, quality: passed })
    expect(measureJointAngles(pose, 'world', 0, 0)[0]).toEqual({ status: 'available', degrees: 90, quality: passed })
    expect(pose.landmarks[23]).toEqual(point(0.75, 0.25))
    expect(pose.worldLandmarks?.[23]).toEqual(point(1, 0, 1))
  })

  it('reports unavailable world landmarks without using the image points', () => {
    const pose = poseWithShoulders()
    const unavailable = { status: 'unavailable', reason: 'missing-world-landmarks', quality: passed }
    for (const worldLandmarks of [undefined, []]) {
      expect(measureJointAngles({ ...pose, worldLandmarks }, 'world', 1600, 800))
        .toEqual([unavailable, unavailable, missing, missing, missing, missing])
    }
  })

  it('checks normalized image bounds in world mode and allows negative world coordinates', () => {
    const pose = poseWithShoulders()
    pose.worldLandmarks![23] = point(-1, 0, 1, 0)
    pose.worldLandmarks![13] = point(-1, 0, -1, 0)
    expect(measureJointAngles(pose, 'world', 1600, 800)[0]).toEqual({
      status: 'available', degrees: 90, quality: passed,
    })
    pose.landmarks[23] = point(-0.01, 0.25)
    expect(measureJointAngles(pose, 'world', 1600, 800)[0]).toEqual({
      status: 'unavailable', reason: 'image-landmark-out-of-frame',
      quality: { status: 'failed', minimumVisibility: 0.9, reason: 'image-landmark-out-of-frame' },
    })
    delete pose.landmarks[23]
    expect(measureJointAngles(pose, 'world', 1600, 800)[0]).toEqual(missing)
  })

  it('uses an explicit threshold configuration and rejects an invalid value', () => {
    const pose = poseWithShoulders()
    const publish = vi.fn()
    createJointMeasurementStream(publish, () => 0, 0.9).acceptPose(pose, 1600, 800)
    expect(publish.mock.lastCall?.[0][0]).toMatchObject({ status: 'available', quality: passed })
    createJointMeasurementStream(publish, () => 0, 0.91).acceptPose(pose, 1600, 800)
    expect(publish.mock.lastCall?.[0][0]).toMatchObject({ status: 'unavailable', reason: 'visibility-below-threshold' })
    createJointMeasurementStream(publish, () => 0, NaN).acceptPose(pose, 1600, 800)
    expect(publish.mock.lastCall?.[0][0]).toMatchObject({
      status: 'unavailable', reason: 'invalid-visibility-threshold',
    })
  })

  it('keeps valid zero angles and independent joint errors', () => {
    const pose = poseWithShoulders()
    pose.landmarks[13] = point(1, 0.25)
    pose.landmarks[12] = point(NaN, 0.25)
    expect(measureJointAngles(pose, 'image', 1600, 800)).toEqual([
      { status: 'available', degrees: 0, quality: passed },
      {
        status: 'unavailable', reason: 'non-finite-image-coordinate',
        quality: { status: 'failed', minimumVisibility: 0.9, reason: 'non-finite-image-coordinate' },
      },
      missing, missing, missing, missing,
    ])
    expect(measureJointAngles(pose, 'image', 0, 800)[0]).toEqual({
      status: 'unavailable', reason: 'invalid-image-dimensions', quality: passed,
    })
    pose.landmarks[13] = pose.landmarks[11]
    expect(measureJointAngles(pose, 'image', 1600, 800)[0]).toEqual({
      status: 'unavailable', reason: 'degenerate-vector', quality: passed,
    })
  })

  it('limits numeric publications and bypasses that limit when one joint becomes unavailable', () => {
    let time = 0
    const publish = vi.fn()
    const stream = createJointMeasurementStream(publish, () => time)
    const pose = poseWithShoulders()
    stream.acceptPose(pose, 1600, 800)
    const original = publish.mock.lastCall?.[0]

    time = 50
    const changed = poseWithShoulders()
    delete changed.landmarks[23]
    changed.landmarks[14] = point(1, 0.25)
    const fresh = stream.acceptPose(changed, 1600, 800)
    expect(fresh?.[1]).toEqual({ status: 'available', degrees: 0, quality: passed })
    expect(fresh?.[1]).not.toEqual(original[1])
    expect(publish).toHaveBeenLastCalledWith([missing, original[1], missing, missing, missing, missing])
    expect(publish).toHaveBeenCalledTimes(2)

    time = 199
    stream.acceptPose(changed, 1600, 800)
    expect(publish).toHaveBeenCalledTimes(2)
    time = 200
    stream.acceptPose(changed, 1600, 800)
    expect(publish).toHaveBeenCalledTimes(3)
    expect(publish.mock.lastCall?.[0][1]).toEqual({ status: 'available', degrees: 0, quality: passed })
  })

  it('immediately clears a low-visibility angle and recovers from a fresh passing frame', () => {
    let time = 0
    const publish = vi.fn()
    const stream = createJointMeasurementStream(publish, () => time)
    stream.acceptPose(poseWithShoulders(), 1600, 800)
    const valid = publish.mock.lastCall?.[0]
    const low = poseWithShoulders()
    low.landmarks[23] = point(0.75, 0.25, 0, 0.69)

    time = 20
    stream.acceptPose(low, 1600, 800)
    expect(publish.mock.lastCall?.[0][0]).toEqual({
      status: 'unavailable', reason: 'visibility-below-threshold',
      quality: { status: 'failed', minimumVisibility: 0.69, reason: 'visibility-below-threshold' },
    })
    expect(publish.mock.lastCall?.[0][1]).toBe(valid[1])

    time = 40
    delete low.landmarks[23]
    stream.acceptPose(low, 1600, 800)
    expect(publish.mock.lastCall?.[0][0]).toEqual(missing)

    time = 100
    stream.acceptPose(poseWithShoulders(), 1600, 800)
    expect(publish).toHaveBeenCalledTimes(3)
    time = 200
    stream.acceptPose(poseWithShoulders(), 1600, 800)
    expect(publish.mock.lastCall?.[0]).toEqual(valid)
  })

  it('clears immediately on method switch and publishes only fresh frames in the chosen method', () => {
    vi.useFakeTimers()
    let time = 0
    const publish = vi.fn()
    const stream = createJointMeasurementStream(publish, () => time)
    const pose = poseWithShoulders()
    stream.acceptPose(pose, 1600, 800)
    expect(publish.mock.lastCall?.[0][0]).toEqual({
      status: 'available', degrees: expect.closeTo(26.565051177, 8), quality: passed,
    })
    time = 50
    stream.acceptPose(pose, 1600, 800)
    stream.selectMethod('world')
    expect(publish).toHaveBeenLastCalledWith(undefined)
    vi.advanceTimersByTime(1000)
    expect(publish).toHaveBeenCalledTimes(2)

    time = 200
    stream.acceptPose(poseWithShoulders(), 1600, 800)
    expect(publish.mock.lastCall?.[0][0]).toEqual({ status: 'available', degrees: 90, quality: passed })
    stream.selectMethod('image')
    expect(publish).toHaveBeenLastCalledWith(undefined)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears on no pose or cleanup and never republishes a suppressed snapshot', () => {
    vi.useFakeTimers()
    let time = 0
    const publish = vi.fn()
    const stream = createJointMeasurementStream(publish, () => time)
    stream.acceptPose(poseWithShoulders(), 1600, 800)
    time = 100
    stream.acceptPose(poseWithShoulders(), 1600, 800)
    stream.acceptPose(undefined, 1600, 800)
    expect(publish).toHaveBeenLastCalledWith(undefined)
    vi.advanceTimersByTime(1000)
    expect(publish).toHaveBeenCalledTimes(2)

    time = 200
    stream.acceptPose(poseWithShoulders(), 1600, 800)
    stream.clear(false)
    stream.acceptPose(undefined, 1600, 800)
    expect(publish).toHaveBeenCalledTimes(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('delivers the same inference frame to both consumers and rejects callbacks from a stopped loop', () => {
    const pose = poseWithShoulders()
    const detectForVideo = vi.fn(() => ({
      landmarks: [pose.landmarks],
      worldLandmarks: [pose.worldLandmarks ?? []],
      close: vi.fn(),
    }))
    let frame!: VideoFrameRequestCallback
    const video = {
      readyState: 2, videoWidth: 1600, videoHeight: 800,
      requestVideoFrameCallback: (callback: VideoFrameRequestCallback) => {
        frame = callback
        return 1
      },
      cancelVideoFrameCallback: vi.fn(),
    } as unknown as HTMLVideoElement
    const onLandmarks = vi.fn()
    const onPose = vi.fn()
    const detection = createPoseDetection()
    const source = {
      video, getLandmarker: () => ({ detectForVideo }), isCameraActive: () => true,
      onDiagnostics: vi.fn(), onLandmarks, onPose,
    }
    detection.start(source)
    frame(0, { presentedFrames: 1 } as VideoFrameCallbackMetadata)
    expect(detectForVideo).toHaveBeenCalledOnce()
    expect(onLandmarks.mock.lastCall?.[0]).toBe(pose.landmarks)
    expect(onPose.mock.lastCall?.[0].landmarks).toBe(pose.landmarks)
    expect(onPose.mock.lastCall?.[0].worldLandmarks).toBe(pose.worldLandmarks)

    const stoppedFrame = frame
    detection.stop()
    detection.start(source)
    stoppedFrame(0, { presentedFrames: 2 } as VideoFrameCallbackMetadata)
    expect(detectForVideo).toHaveBeenCalledOnce()
    expect(onLandmarks).toHaveBeenLastCalledWith(undefined)
    expect(onPose).toHaveBeenLastCalledWith(undefined)
    detection.stop()
  })
})
