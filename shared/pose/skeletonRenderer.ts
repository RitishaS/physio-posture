import { PoseLandmarker } from '@mediapipe/tasks-vision'
import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { jointAngleLandmarkIndices } from './jointAngles'
import { measuredJoints } from './jointMeasurements'
import type { MeasurementMethod, measureJointAngles } from './jointMeasurements'
import { getPostureLandmarks, measurePostureDeviations } from './postureDeviation'
import type { PostureDeviation } from './postureDeviation'
import { getVisualizationPolicy } from './postureVisualization'
import type { VisualizationMode, VisualizationView } from './postureVisualization'
import { standingDrawings, type AngleDrawingFrame, type StandingDrawing, type StandingFrame } from './standingVisualization'

type Landmarks = readonly (Readonly<NormalizedLandmark> | undefined)[]
type ImagePoint = Pick<NormalizedLandmark, 'x' | 'y'>
type JointMeasurements = Readonly<ReturnType<typeof measureJointAngles>>
type LabelBox = { x: number; y: number; width: number; height: number }
type MarkerCircle = ImagePoint & { radius: number }
type AngleLabels = {
  origin: LabelBox
  labels: { point: ImagePoint; text: string }[]
  markers?: MarkerCircle[]
}
type DeviationAnnotation = PostureDeviation & { label: string }
const poseConnections = PoseLandmarker.POSE_CONNECTIONS.map(({ start, end }) => [start, end] as const)
const deviationLabels = {
  shoulder: 'Shoulder alignment tilt',
  hip: 'Hip alignment tilt',
  trunk: 'Trunk inclination',
} as const
const angleColor = '#ff795e'
const standingColor = '#39e2ed'

interface SkeletonOptions {
  // Provisional drawing filter only. This value has no clinical validation.
  visibilityThreshold?: number
  mirrored?: boolean
  bodyGuide?: boolean
  staticAngleLabels?: boolean
}

function midpoint(a: ImagePoint, b: ImagePoint): ImagePoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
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

function drawReferenceLines(
  context: CanvasRenderingContext2D,
  rect: NonNullable<ReturnType<typeof containedVideoRect>>,
  hipVertical: ImagePoint | undefined,
  hipHorizontal: ImagePoint | undefined,
  shoulderHorizontal: ImagePoint | undefined,
) {
  if (!hipVertical && !hipHorizontal && !shoulderHorizontal) return

  context.save()
  try {
    context.strokeStyle = '#a3a3a3'
    context.lineWidth = 1.5
    context.setLineDash([6, 4])
    context.beginPath()
    if (hipVertical) {
      const { x } = hipVertical
      context.moveTo(x, rect.y)
      context.lineTo(x, rect.y + rect.height)
    }
    if (hipHorizontal) {
      const { y } = hipHorizontal
      context.moveTo(rect.x, y)
      context.lineTo(rect.x + rect.width, y)
    }
    if (shoulderHorizontal) {
      const { y } = shoulderHorizontal
      context.moveTo(rect.x, y)
      context.lineTo(rect.x + rect.width, y)
    }
    context.stroke()
  } finally {
    context.restore()
  }
}

function drawDeviations(context: CanvasRenderingContext2D, deviations: DeviationAnnotation[], maxRadius: number) {
  context.strokeStyle = angleColor
  // A narrower stroke leaves the underlying skeleton visible along shared segments.
  context.lineWidth = 1
  context.beginPath()
  for (const { start, end, anchor, axis, degrees } of deviations) {
    context.moveTo(start.x, start.y)
    context.lineTo(end.x, end.y)

    const dx = end.x - anchor.x
    const dy = end.y - anchor.y
    const radius = Math.min(maxRadius, Math.hypot(dx, dy) * 0.55)
    if (degrees === 0 || radius < 3) continue

    // Select the axis ray facing the endpoint. A perpendicular segment is
    // equally close to either ray, so use the positive direction in that case.
    const horizontal = axis === 'horizontal'
    const axisX = horizontal ? (dx < 0 ? -1 : 1) : 0
    const axisY = horizontal ? 0 : (dy < 0 ? -1 : 1)
    const counterclockwise = axisX * dy - axisY * dx < 0
    const bearing = Math.atan2(axisY, axisX)
    const sweep = degrees * Math.PI / 180 * (counterclockwise ? -1 : 1)
    context.moveTo(anchor.x + axisX * radius, anchor.y + axisY * radius)
    context.arc(anchor.x, anchor.y, radius, bearing, bearing + sweep, counterclockwise)
  }
  context.stroke()
}

function drawAngleArcs(
  context: CanvasRenderingContext2D,
  points: readonly (ImagePoint | undefined)[],
  measurements: JointMeasurements,
  visibleJoints: ReturnType<typeof getVisualizationPolicy>['joints'],
  maxRadius: number,
  mirrored: boolean,
) {
  let hasArc = false
  context.beginPath()
  measuredJoints.forEach(({ key }, index) => {
    if (!visibleJoints.includes(key)) return
    const measurement = measurements[index]
    if (measurement?.status !== 'available' || measurement.quality.status !== 'passed' ||
      !Number.isFinite(measurement.degrees) || measurement.degrees <= 0) return

    const [a, b, c] = jointAngleLandmarkIndices[key]
    const from = points[a]
    const vertex = points[b]
    const to = points[c]
    if (!from || !vertex || !to) return

    const fromX = from.x - vertex.x
    const fromY = from.y - vertex.y
    const toX = to.x - vertex.x
    const toY = to.y - vertex.y
    const radius = Math.min(maxRadius, 0.3 * Math.min(Math.hypot(fromX, fromY), Math.hypot(toX, toY)))
    if (!Number.isFinite(radius) || radius < 3) return

    const start = Math.atan2(fromY, fromX)
    let sweep = Math.atan2(toY, toX) - start
    if (sweep > Math.PI) sweep -= 2 * Math.PI
    if (sweep < -Math.PI) sweep += 2 * Math.PI
    if (Math.abs(sweep) < 1e-6) return
    // Opposite rays have two equal sweeps. Keep the chosen side when mirroring.
    if (Math.abs(sweep) === Math.PI) sweep = mirrored ? -Math.PI : Math.PI

    context.moveTo(vertex.x + radius * Math.cos(start), vertex.y + radius * Math.sin(start))
    context.arc(vertex.x, vertex.y, radius, start, start + sweep, sweep < 0)
    hasArc = true
  })
  if (hasArc) {
    context.strokeStyle = angleColor
    context.lineWidth = 2
    context.stroke()
  }
}

function drawAngleLabels(
  context: CanvasRenderingContext2D,
  points: readonly (ImagePoint | undefined)[],
  measurements: JointMeasurements | undefined,
  visibleJoints: ReturnType<typeof getVisualizationPolicy>['joints'],
  deviations: DeviationAnnotation[],
  width: number,
  height: number,
  standing?: AngleLabels,
) {
  const padding = 4
  const gap = 6
  const labelHeight = 20
  if (height < labelHeight) return

  const placed: LabelBox[] = []
  context.save()
  try {
    context.font = '600 12px system-ui, sans-serif'
    context.textAlign = 'left'
    context.textBaseline = 'middle'
    function drawLabel(point: ImagePoint, text: string, allowOverlap: boolean) {
      const labelWidth = Math.ceil(context.measureText(text).width) + 2 * padding
      if (labelWidth > width) return

      const left = point.x - labelWidth - gap
      const right = point.x + gap
      const sides = point.x < width / 2 ? [left, right] : [right, left]
      function candidateAt(x: number, offset: number): LabelBox {
        return {
          x: Math.max(0, Math.min(x, width - labelWidth)),
          y: Math.max(0, Math.min(point.y + offset, height - labelHeight)),
          width: labelWidth,
          height: labelHeight,
        }
      }
      function fits(candidate: LabelBox) {
        return placed.every((other) => (
          candidate.x + candidate.width <= other.x || other.x + other.width <= candidate.x ||
          candidate.y + candidate.height <= other.y || other.y + other.height <= candidate.y
        )) && !standing?.markers?.some(marker => {
          // Both marker and box are in CSS pixels, independent of the backing-store DPR.
          const x = marker.x - standing.origin.x
          const y = marker.y - standing.origin.y
          const dx = Math.max(candidate.x - x, 0, x - candidate.x - candidate.width)
          const dy = Math.max(candidate.y - y, 0, y - candidate.y - candidate.height)
          return dx * dx + dy * dy < (marker.radius + 1) ** 2
        })
      }
      function placeStandingLabel() {
        // Prefer the outside of the body near the vertex. Only try the next
        // row when neither side has room, then omit if still crowded.
        for (const offsets of [[-26, -10, -20, -38], [6, 0, 16, -46, 26]]) {
          for (const side of sides) {
            for (let shift = 0; shift <= 32; shift += 4) {
              for (const offset of offsets) {
                const candidate = candidateAt(side + (side === left ? -shift : shift), offset)
                if (fits(candidate)) return candidate
              }
            }
          }
        }
      }
      const offsets = [-labelHeight - gap, gap, labelHeight + gap, -2 * labelHeight - gap]
      const box = standing?.markers ? placeStandingLabel()
        : offsets.flatMap(offset => sides.map(x => candidateAt(x, offset))).find(fits)
          ?? (allowOverlap ? candidateAt(sides[0], offsets[0]) : undefined)
      if (!box) return

      context.fillStyle = 'rgba(18, 12, 12, 0.92)'
      const x = box.x + (standing?.origin.x ?? 0)
      const y = box.y + (standing?.origin.y ?? 0)
      context.fillRect(x, y, box.width, box.height)
      context.fillStyle = standing ? standingColor : angleColor
      context.fillText(text, x + padding, y + labelHeight / 2)
      placed.push(box)
    }

    if (standing) {
      for (const { point, text } of standing.labels) {
        drawLabel({ x: point.x - standing.origin.x, y: point.y - standing.origin.y }, text, false)
      }
    }
    if (measurements) {
      measuredJoints.forEach(({ key }, index) => {
        if (!visibleJoints.includes(key)) return
        const point = points[jointAngleLandmarkIndices[key][1]]
        const measurement = measurements[index]
        if (!point || measurement?.status !== 'available' || !Number.isFinite(measurement.degrees)) return
        drawLabel(point, `${measurement.degrees.toFixed(1)}°`, true)
      })
    }
    for (const { label, degrees, anchor } of deviations) {
      drawLabel(anchor, `${label} ${degrees.toFixed(1)}°`, false)
    }
  } finally {
    context.restore()
  }
}

type Policy = ReturnType<typeof getVisualizationPolicy>
type Line = [ImagePoint, ImagePoint]

function strokeStanding(context: CanvasRenderingContext2D, color: string, width: number) {
  context.strokeStyle = '#111827'
  context.lineWidth = width + 2
  context.stroke()
  context.strokeStyle = color
  context.lineWidth = width
  context.stroke()
}

function drawStanding(context: CanvasRenderingContext2D, drawings: StandingDrawing[],
  project: (point: ImagePoint) => ImagePoint, rect: LabelBox, mirrored: boolean, standing = false): AngleLabels | undefined {
  if (!drawings.length) return
  const labels = []
  const measured: (() => void)[] = []
  const arcs: (() => void)[] = []
  const maxRadius = Math.min(rect.width, rect.height) * .08
  for (const drawing of drawings) {
    const { reference, degrees } = drawing
    const vertex = project(drawing.vertex)
    const { x, y } = vertex
    const end = project(drawing.end)
    const dx = end.x - x
    const dy = end.y - y
    const length = Math.hypot(dx, dy)
    const proximal = drawing.proximal && project(drawing.proximal)
    let rx = 0
    let ry = -1
    let extent = length
    if (reference === 'horizontal') {
      rx = dx === 0 ? (mirrored ? -1 : 1) : Math.sign(dx)
      ry = 0
    } else if (proximal) {
      // At the knee continue hip -> knee. At the ankle point back to the knee.
      const direction = reference === 'continuation' ? -1 : 1
      rx = (proximal.x - x) * direction
      ry = (proximal.y - y) * direction
      if (reference === 'included') extent = Math.hypot(rx, ry)
    }
    const start = Math.atan2(ry, rx)
    const radius = Math.min(maxRadius, .38 * length, .38 * extent)
    // Extend only constructed axes. The included-angle ray ends at the knee.
    const guide = standing && reference !== 'included' ? extent + 24 : extent
    if (standing) context.lineCap = 'butt'
    context.setLineDash(standing ? [9, 6] : [5, 4])
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + Math.cos(start) * guide, y + Math.sin(start) * guide)
    // Wider dashes remain visible along both edges even if the extension is clipped.
    if (standing) strokeStanding(context, '#22C55E', 8)
    else {
      context.strokeStyle = '#ced5df'
      context.lineWidth = 1.5
      context.stroke()
    }
    context.setLineDash([])
    const segment = () => {
      context.beginPath()
      if (proximal && reference === 'continuation') {
        context.moveTo(proximal.x, proximal.y)
        context.lineTo(x, y)
      } else context.moveTo(x, y)
      context.lineTo(end.x, end.y)
    }
    let measuredPath = segment
    if (!standing) segment()
    if (degrees !== 0 && radius >= 3) {
      // The projected rays select the drawing direction only. The observation
      // owns the magnitude and the displayed sign, even on a mirrored canvas.
      const cross = rx * dy - ry * dx
      const reverse = Math.abs(degrees) === 180 ? mirrored : cross < 0
      const sweep = Math.abs(degrees) * Math.PI / 180
      const arc = () => {
        context.moveTo(x + radius * Math.cos(start), y + radius * Math.sin(start))
        context.arc(x, y, radius, start, start + (reverse ? -sweep : sweep), reverse)
      }
      if (standing) {
        // On short rays a separate arc outline can cover the entire visible
        // segment between the landmark borders. Stroke them as one path.
        if (radius < 8) measuredPath = () => {
          segment()
          arc()
        }
        else arcs.push(arc)
      } else arc()
    }
    if (standing) measured.push(measuredPath)
    else {
      context.strokeStyle = standingColor
      context.lineWidth = 2
      context.stroke()
    }
    labels.push({ point: vertex, text: drawing.label + ' ' + degrees.toFixed(1) + '°' })
  }
  // Draw all guides before any measurements so a shared shin cannot hide a ray.
  if (standing) {
    context.lineCap = 'round'
    for (const segment of measured) {
      segment()
      strokeStanding(context, '#EF4444', 3)
    }
    for (const arc of arcs) {
      context.beginPath()
      arc()
      strokeStanding(context, standingColor, 2)
    }
    return { origin: rect, labels, markers: [] }
  }
  drawAngleLabels(context, [], undefined, [], [], rect.width, rect.height, { origin: rect, labels })
}

function drawStaticPosture(
  context: CanvasRenderingContext2D,
  landmarks: Landmarks,
  project: (point: ImagePoint) => ImagePoint,
  skeleton: NonNullable<Policy['skeleton']>,
  visible: Policy['deviations'],
  skeletonVisible: boolean,
  allLandmarksVisible: boolean,
  references: boolean,
  highlights: boolean,
  bodyGuide: boolean,
  threshold: number,
  video: HTMLVideoElement,
  annotationViewport?: { width: number; height: number },
  cleanStanding = false,
  drawSelected?: (ctx: CanvasRenderingContext2D) => AngleLabels | undefined,
) {
  const purple = '#A855F7'
  const guides: Line[] = []
  const base: Line[] = []
  const red: Line[] = []
  const annotations: DeviationAnnotation[] = []
  const valid = landmarks.map((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
    p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 &&
    p.visibility >= threshold && p.visibility <= 1 ? p : undefined)
  if (!cleanStanding && bodyGuide && references && visible.length) {
    const head = skeleton.bilateral && valid[7] && valid[8] ? midpoint(valid[7], valid[8]) : valid[skeleton.markers[0]]
    const shoulder = skeleton.bilateral && valid[11] && valid[12]
      ? midpoint(valid[11], valid[12]) : valid[skeleton.bilateral ? 11 : skeleton.markers[1]]
    const top = head ?? shoulder
    const ankle = skeleton.bilateral && valid[27] && valid[28]
      ? midpoint(valid[27], valid[28]) : valid[skeleton.markers[skeleton.markers.length - 1]]
    if (top && ankle && top.y < ankle.y) guides.push([project({ x: ankle.x, y: top.y }), project(ankle)])
  }
  const connections = allLandmarksVisible ? poseConnections : skeleton.connections
  for (const [a, b] of connections) {
    const from = valid[a]
    const to = valid[b]
    if (from && to) base.push([project(from), project(to)])
  }
  if (skeleton.bilateral) {
    const head = getHeadToShoulderSegment(valid, threshold)
    if (head) base.push([project(head.head), project(head.shoulders)])
  }

  // In execution, torso links belong to the skeleton. Never derive guides
  // or labels from the separate legacy preview calculations here.
  if (cleanStanding && !allLandmarksVisible) {
    const links = skeleton.bilateral ? [[11, 12], [23, 24], [11, 23], [12, 24]]
      : [[skeleton.markers[1], skeleton.markers[2]]]
    for (const [a, b] of links) {
      const from = valid[a]
      const to = valid[b]
      if (from && to) base.push([project(from), project(to)])
    }
  }
  const geometry = cleanStanding ? undefined :
    measurePostureDeviations(getPostureLandmarks(valid), video.videoWidth, video.videoHeight)
  for (const key of ['shoulder', 'hip', 'trunk'] as const) {
    const segment = geometry?.[key]
    if (!segment || (!skeleton.bilateral && key !== 'trunk')) continue
    const start = project(segment.start)
    const end = project(segment.end)
    const enabled = visible.includes(key)
    if (annotationViewport && highlights && enabled) {
      annotations.push({ ...segment, start, end, anchor: project(segment.anchor), label: deviationLabels[key] })
    }
    const layer = highlights && enabled ? red : base
    layer.push([start, end])
    if (!references || !enabled) continue

    const { x, y } = project(segment.anchor)
    const length = Math.hypot(end.x - start.x, end.y - start.y)
    if (segment.axis === 'horizontal') {
      guides.push([{ x: x - length * 0.6, y }, { x: x + length * 0.6, y }])
    } else {
      const extent = (end.y > y ? 1 : -1) * length
      guides.push([{ x, y: y - extent * 0.05 }, { x, y: y + extent * 1.05 }])
    }
  }

  context.lineCap = 'round'
  context.lineJoin = 'round'
  function stroke(lines: Line[], color: string, width: number) {
    if (!lines.length) return
    context.strokeStyle = color
    context.lineWidth = width
    context.beginPath()
    for (const [from, to] of lines) {
      context.moveTo(from.x, from.y)
      context.lineTo(to.x, to.y)
    }
    context.stroke()
  }
  stroke(guides, '#22C55E', 2)
  if (skeletonVisible) stroke(base, purple, 3)
  stroke(red, annotationViewport ? angleColor : '#EF4444', 3)
  if (annotationViewport && annotations.length) {
    drawAngleLabels(context, [], undefined, [], annotations, annotationViewport.width, annotationViewport.height)
  }

  const selected = drawSelected?.(context)
  if (!skeletonVisible && !allLandmarksVisible) return selected
  const markers = allLandmarksVisible ? valid : skeleton.markers.map(index => valid[index])
  const radius = allLandmarksVisible ? 3 : 4.5
  context.fillStyle = purple
  context.strokeStyle = '#FFFFFF'
  context.lineWidth = 1.5
  context.beginPath()
  for (const point of markers) {
    if (!point) continue
    const { x, y } = project(point)
    selected?.markers?.push({ x, y, radius: radius + context.lineWidth / 2 })
    context.moveTo(x + radius, y)
    context.arc(x, y, radius, 0, 2 * Math.PI)
  }
  context.fill()
  context.stroke()
  return selected
}

export function createSkeletonRenderer(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  { visibilityThreshold = 0.5, mirrored: initiallyMirrored = false, bodyGuide = false, staticAngleLabels = false }: SkeletonOptions = {},
) {
  let landmarks: Landmarks | undefined
  let measurements: JointMeasurements | undefined
  let measurementMethod: MeasurementMethod | undefined
  let selection: readonly string[] | undefined
  let standingFrame: StandingFrame | AngleDrawingFrame | undefined
  let frameWidth = 0
  let frameHeight = 0
  let mirrored = initiallyMirrored
  let staticSkeletonVisible = true
  let allLandmarksVisible = false
  let landmarkMarkersVisible = true
  let referenceLinesVisible = false
  let deviationLinesVisible = false
  let visualization = getVisualizationPolicy('general', '')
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

      if (standingFrame && (!standingFrame.isCurrent() || standingFrame.size.width !== video.videoWidth ||
          standingFrame.size.height !== video.videoHeight)) {
        standingFrame = undefined
      }
      if (frameWidth !== video.videoWidth || frameHeight !== video.videoHeight) landmarks = undefined
      const rect = containedVideoRect(width, height, video.videoWidth, video.videoHeight)
      if (!landmarks?.length || !rect || !pixelWidth || !pixelHeight) return

      const project = ({ x, y }: ImagePoint): ImagePoint => ({
        x: rect.x + (mirrored ? 1 - x : x) * rect.width,
        y: rect.y + y * rect.height,
      })
      const points = visualization.skeleton ? [] : landmarks.map((landmark) => {
        if (!landmark || !Number.isFinite(landmark.x) || !Number.isFinite(landmark.y) ||
          !Number.isFinite(landmark.visibility) || landmark.visibility < visibilityThreshold) {
          return undefined
        }
        return project(landmark)
      })
      const headToShoulder = visualization.skeleton ? undefined : getHeadToShoulderSegment(landmarks, visibilityThreshold)
      const posture = !visualization.skeleton && selection === undefined && visualization.deviations.length &&
        (referenceLinesVisible || deviationLinesVisible)
        ? getPostureLandmarks(landmarks)
        : undefined
      const deviations = deviationLinesVisible && posture
        ? measurePostureDeviations(posture, video.videoWidth, video.videoHeight)
        : undefined
      const annotations: DeviationAnnotation[] = []
      if (deviations) {
        for (const key of visualization.deviations) {
          const deviation = deviations[key]
          if (!deviation) continue
          annotations.push({
            ...deviation,
            label: deviationLabels[key],
            start: project(deviation.start),
            end: project(deviation.end),
            anchor: project(deviation.anchor),
          })
        }
      }

      const selected = selection
      const drawings = selected?.length && standingFrame
        ? 'drawings' in standingFrame
          ? standingFrame.drawings.filter(({ key }) => selected.includes(key))
          : standingDrawings(standingFrame, landmarks, selected)
        : []

      context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0)
      context.save()
      try {
        // Keep off-frame landmarks and strokes out of the letterbox.
        context.beginPath()
        context.rect(rect.x, rect.y, rect.width, rect.height)
        context.clip()
        if (visualization.skeleton) {
          const selectedLabels = drawStaticPosture(context, landmarks, project, visualization.skeleton, visualization.deviations,
            staticSkeletonVisible, allLandmarksVisible, referenceLinesVisible, deviationLinesVisible, bodyGuide,
            visibilityThreshold, video, staticAngleLabels ? { width, height } : undefined, selection !== undefined,
            ctx => drawStanding(ctx, drawings, project, rect, mirrored, !!standingFrame && !('drawings' in standingFrame)))
          if (selectedLabels) drawAngleLabels(context, [], undefined, [], [], rect.width, rect.height, selectedLabels)
          return
        }

        if (posture) {
          const hips = posture.hips && project(posture.hips.midpoint)
          const shoulders = posture.shoulders && project(posture.shoulders.midpoint)
          drawReferenceLines(
            context, rect,
            visualization.deviations.includes('trunk') && (referenceLinesVisible || deviations?.trunk) ? hips : undefined,
            visualization.deviations.includes('hip') && (referenceLinesVisible || deviations?.hip) ? hips : undefined,
            visualization.deviations.includes('shoulder') && (referenceLinesVisible || deviations?.shoulder) ? shoulders : undefined,
          )
        }

        context.strokeStyle = '#48f2db'
        context.lineWidth = 2
        context.beginPath()
        for (const [start, end] of poseConnections) {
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
        if (annotations.length) {
          drawDeviations(context, annotations, Math.min(rect.width, rect.height) * 0.08)
        }

        if (landmarkMarkersVisible) {
          context.fillStyle = '#ffffff'
          context.beginPath()
          for (const point of points) {
            if (!point) continue
            context.moveTo(point.x + 3, point.y)
            context.arc(point.x, point.y, 3, 0, 2 * Math.PI)
          }
          context.fill()
        }
        drawStanding(context, drawings, project, rect, mirrored)
        if (measurements && visualization.joints.length && measurementMethod === 'image') {
          drawAngleArcs(context, points, measurements, visualization.joints, Math.min(rect.width, rect.height) * 0.08, mirrored)
        }
      } finally {
        context.restore()
      }
      if ((measurements && visualization.joints.length) || annotations.length) {
        drawAngleLabels(context, points, measurements, visualization.joints, annotations, width, height)
      }
    } catch {
      // Hide any partial drawing and leave detection and model cleanup running.
      failed = true
      standingFrame = undefined
      landmarks = undefined
      measurements = undefined
      context = undefined
      canvas.hidden = true
    }
  }

  function render(nextLandmarks?: Landmarks, nextMeasurements?: JointMeasurements, nextMethod?: MeasurementMethod,
    frame?: StandingFrame | AngleDrawingFrame) {
    if (disposed || failed) return
    // Redraws must use the same coordinates and values even if inference reuses its buffers.
    standingFrame = frame && ('drawings' in frame ? frame : { ...frame, size: { ...frame.size },
      observations: frame.observations.map(value => ({ ...value })) })
    landmarks = frame ? nextLandmarks?.map(point => point && { ...point }) : nextLandmarks
    frameWidth = video.videoWidth
    frameHeight = video.videoHeight
    measurements = nextMeasurements
    measurementMethod = nextMethod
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
    setStandingSelection(next?: readonly string[]) {
      if (selection === next) return
      selection = next
      if (!next) standingFrame = undefined
      redraw()
    },
    clearStandingFrame() {
      if (!standingFrame) return
      standingFrame = undefined
      redraw()
    },
    setVisualization(mode: VisualizationMode, view: VisualizationView) {
      const next = getVisualizationPolicy(mode, view)
      if (next === visualization) return
      visualization = next
      if (standingFrame) return render()
      redraw()
    },
    setReferenceLinesVisible(visible: boolean) {
      if (visible === referenceLinesVisible) return
      referenceLinesVisible = visible
      redraw()
    },
    setDeviationLinesVisible(visible: boolean) {
      if (visible === deviationLinesVisible) return
      deviationLinesVisible = visible
      redraw()
    },
    setStaticSkeletonVisible(visible: boolean) {
      if (visible === staticSkeletonVisible) return
      staticSkeletonVisible = visible
      redraw()
    },
    setAllLandmarksVisible(visible: boolean) {
      if (visible === allLandmarksVisible) return
      allLandmarksVisible = visible
      redraw()
    },
    setLandmarkMarkersVisible(visible: boolean) {
      if (visible === landmarkMarkersVisible) return
      landmarkMarkersVisible = visible
      redraw()
    },
    setMirrored(enabled: boolean) {
      if (enabled === mirrored) return
      mirrored = enabled
      redraw()
    },
    clearAngles() {
      if (measurements) render(landmarks)
    },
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
