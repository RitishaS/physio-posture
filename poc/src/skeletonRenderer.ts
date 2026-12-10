import { PoseLandmarker } from '@mediapipe/tasks-vision'
import type { NormalizedLandmark } from '@mediapipe/tasks-vision'

type Landmarks = readonly (Readonly<NormalizedLandmark> | undefined)[]
type ImagePoint = Pick<NormalizedLandmark, 'x' | 'y'>

interface SkeletonOptions {
  // Provisional drawing filter only. This value has no clinical validation.
  visibilityThreshold?: number
  mirrored?: boolean
}

function getHeadToShoulderSegment(landmarks: Landmarks, visibilityThreshold: number) {
  const required = [landmarks[7], landmarks[8], landmarks[11], landmarks[12]]
  const isUnitValue = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1
  if (!required.every((point): point is Readonly<NormalizedLandmark> =>
    !!point &&
    isUnitValue(point.x) && isUnitValue(point.y) &&
    isUnitValue(point.visibility) && point.visibility >= visibilityThreshold
  )) return undefined

  const [leftEar, rightEar, leftShoulder, rightShoulder] = required
  const midpoint = (a: ImagePoint, b: ImagePoint): ImagePoint => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  })
  const head = midpoint(leftEar, rightEar)
  const shoulders = midpoint(leftShoulder, rightShoulder)
  if (head.x === shoulders.x && head.y === shoulders.y) return undefined
  return { head, shoulders }
}

function containedVideoRect(width: number, height: number, videoWidth: number, videoHeight: number) {
  if (![width, height, videoWidth, videoHeight].every((size) => Number.isFinite(size) && size > 0)) {
    return undefined
  }

  const scale = Math.min(width / videoWidth, height / videoHeight)
  const contentWidth = videoWidth * scale
  const contentHeight = videoHeight * scale
  return {
    x: (width - contentWidth) / 2,
    y: (height - contentHeight) / 2,
    width: contentWidth,
    height: contentHeight,
  }
}

export function createSkeletonRenderer(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  { visibilityThreshold = 0.5, mirrored = false }: SkeletonOptions = {},
) {
  let landmarks: Landmarks | undefined
  let context: CanvasRenderingContext2D | undefined
  let disposed = false
  let failed = false
  let resolutionQuery: MediaQueryList | undefined

  function redraw() {
    if (disposed || failed) return

    try {
      context ??= canvas.getContext('2d') ?? undefined
      if (!context) throw new Error('Canvas 2D is unavailable')

      const { width, height } = canvas.getBoundingClientRect()
      const ratio = window.devicePixelRatio || 1
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight

      // Clear in backing-store pixels and replace the transform on every draw.
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, pixelWidth, pixelHeight)

      const rect = containedVideoRect(width, height, video.videoWidth, video.videoHeight)
      if (!landmarks?.length || !rect || !pixelWidth || !pixelHeight) return

      const project = ({ x, y }: ImagePoint): ImagePoint => ({
        x: rect.x + (mirrored ? 1 - x : x) * rect.width,
        y: rect.y + y * rect.height,
      })
      const points = landmarks.map((landmark) => {
        if (!landmark || !Number.isFinite(landmark.x) || !Number.isFinite(landmark.y) ||
          !Number.isFinite(landmark.visibility) || landmark.visibility < visibilityThreshold) {
          return undefined
        }
        return project(landmark)
      })
      const headToShoulder = getHeadToShoulderSegment(landmarks, visibilityThreshold)

      context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0)
      context.save()
      try {
        // Keep off-frame landmarks and strokes out of the letterbox.
        context.beginPath()
        context.rect(rect.x, rect.y, rect.width, rect.height)
        context.clip()

        context.strokeStyle = '#48f2db'
        context.lineWidth = 2
        context.beginPath()
        for (const { start, end } of PoseLandmarker.POSE_CONNECTIONS) {
          const from = points[start]
          const to = points[end]
          if (!from || !to) continue
          context.moveTo(from.x, from.y)
          context.lineTo(to.x, to.y)
        }
        if (headToShoulder) {
          const from = project(headToShoulder.head)
          const to = project(headToShoulder.shoulders)
          context.moveTo(from.x, from.y)
          context.lineTo(to.x, to.y)
        }
        context.stroke()

        context.fillStyle = '#ffffff'
        context.beginPath()
        for (const point of points) {
          if (!point) continue
          context.moveTo(point.x + 3, point.y)
          context.arc(point.x, point.y, 3, 0, 2 * Math.PI)
        }
        context.fill()
      } finally {
        context.restore()
      }
    } catch {
      // Hide any partial drawing and leave detection and model cleanup running.
      failed = true
      landmarks = undefined
      context = undefined
      canvas.hidden = true
    }
  }

  function render(nextLandmarks?: Landmarks) {
    if (disposed || failed) return
    landmarks = nextLandmarks
    redraw()
  }

  function clearVideo() {
    render()
  }

  function watchResolution() {
    resolutionQuery?.removeEventListener('change', onResolutionChange)
    resolutionQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    resolutionQuery.addEventListener('change', onResolutionChange)
  }

  function onResolutionChange() {
    if (disposed) return
    watchResolution()
    redraw()
  }

  const observer = new ResizeObserver(redraw)
  observer.observe(canvas)
  window.addEventListener('resize', redraw)
  video.addEventListener('resize', redraw)
  video.addEventListener('emptied', clearVideo)
  watchResolution()
  canvas.hidden = false
  redraw()

  return {
    render,
    dispose() {
      if (disposed) return
      render()
      disposed = true
      context = undefined
      observer.disconnect()
      window.removeEventListener('resize', redraw)
      video.removeEventListener('resize', redraw)
      video.removeEventListener('emptied', clearVideo)
      resolutionQuery?.removeEventListener('change', onResolutionChange)
      resolutionQuery = undefined
    },
  }
}
