import { measuredJoints } from '../../shared/pose/jointMeasurements'
import type { MeasurementMethod, measureJointAngles } from '../../shared/pose/jointMeasurements'
import type { PoseModel } from '../../shared/pose/poseLandmarker'

export const testIds = [
  'A01', 'A02', 'A03', 'A04', 'A05', 'A06',
  'B01', 'B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08', 'B09', 'B10', 'B11', 'B12', 'B13', 'B14',
  'C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08',
  'D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11', 'D12', 'D13',
  'E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08',
] as const

export const movementCases = [
  'matched_performance_sequence', 'neutral_standing', 'chair_sitting', 'arm_elevation',
  'shoulder_abduction', 'shoulder_flexion', 'arm_at_side', 'elbow_bend', 'supported_knee_bend',
  'squat', 'bent_knee_raise', 'supported_balance', 'ankle_tracking', 'recumbent_tracking',
  'head_rotation', 'head_forward_bend', 'head_side_tilt', 'body_rotation', 'distance_change',
  'partial_visibility', 'ear_shoulder_occlusion', 'leave_and_reenter', 'background_person',
  'model_switch', 'not_applicable',
] as const
export const cameraViews = ['front', 'rear', 'left_side', 'right_side', 'oblique', 'not_applicable'] as const

export interface TrialMetadata {
  trialId: string
  testId: string
  volunteerCode: string
  movementCase: string
  cameraView: string
}

interface TrialConfiguration {
  model: PoseModel
  delegate: 'GPU' | 'CPU'
  method: MeasurementMethod
}

type StopReason = 'manual' | 'camera_stopped' | 'camera_disconnected' | 'configuration_changed'
  | 'inference_error' | 'duration_limit' | 'row_limit' | 'unmount'
type Measurements = Readonly<ReturnType<typeof measureJointAngles>>
type Cell = string | number | undefined
type Row = [type: string, elapsed: number, frame: number | undefined, ...details: Cell[]]

const maxDurationMs = 180_000
const maxRows = 30_000
const header = 'record_type,trial_id,test_id,volunteer_code,elapsed_ms,frame_id,movement_case,camera_view,model,delegate,measurement_method,joint_id,angle_deg,quality_status,unavailable_reason,minimum_landmark_visibility,inference_duration_ms,stop_reason'

function normalizeMetadata(metadata: TrialMetadata): TrialMetadata {
  return {
    trialId: metadata.trialId.trim().toUpperCase(),
    testId: metadata.testId,
    volunteerCode: metadata.volunteerCode.trim().toUpperCase(),
    movementCase: metadata.movementCase,
    cameraView: metadata.cameraView,
  }
}

export function validateTrialMetadata(input: TrialMetadata): string | undefined {
  const metadata = normalizeMetadata(input)
  if (!/^T[0-9]{3,10}$/.test(metadata.trialId)) return 'Use T followed by 3 to 10 digits for the trial ID.'
  if (!/^V[0-9]{3,10}$/.test(metadata.volunteerCode)) return 'Use V followed by 3 to 10 digits for the volunteer code.'
  if (!testIds.some((id) => id === metadata.testId)) return 'Select a protocol test ID.'
  if (!movementCases.some((code) => code === metadata.movementCase)) return 'Select a movement case.'
  if (!cameraViews.some((code) => code === metadata.cameraView)) return 'Select a camera view.'
}

export function escapeCsvCell(value: Cell): string {
  if (typeof value !== 'string') return String(value ?? '')
  const safe = /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value
  return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}

function finite(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) ? value : undefined
}

export function createTrialRecorder(now = () => performance.now(), onBoundary = () => {}) {
  let trial: {
    token: symbol
    startedAt: number
    metadata: TrialMetadata
    configuration: TrialConfiguration
    rows: Row[]
    frameCount: number
    bucket: number
    end?: { elapsed: number; reason: StopReason }
  } | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined

  function stop(reason: StopReason) {
    if (!trial || trial.end) return
    const elapsed = Math.min(maxDurationMs, Math.max(0, now() - trial.startedAt))
    trial.end = { elapsed, reason: elapsed >= maxDurationMs ? 'duration_limit' : reason }
    trial.rows.push(['trial_end', elapsed, undefined, undefined, undefined, undefined, undefined, undefined, undefined, trial.end.reason])
    clearTimeout(timeout)
    timeout = undefined
    if (trial.end.reason === 'duration_limit' || trial.end.reason === 'row_limit') onBoundary()
  }

  return {
    start(input: TrialMetadata, configuration: TrialConfiguration | undefined, cameraActive: boolean) {
      if (trial) return 'Clear the current trial before starting another.'
      if (!cameraActive || !configuration || !['GPU', 'CPU'].includes(configuration.delegate)) {
        return 'Start the camera and wait for the model to be ready.'
      }
      const error = validateTrialMetadata(input)
      if (error) return error
      const token = Symbol()
      trial = {
        token, startedAt: now(), metadata: normalizeMetadata(input), configuration: { ...configuration },
        rows: [], frameCount: 0, bucket: -1,
      }
      function expire() {
        if (trial?.token !== token || trial.end) return
        const remaining = maxDurationMs - (now() - trial.startedAt)
        if (remaining > 0) timeout = setTimeout(expire, Math.ceil(remaining))
        else stop('duration_limit')
      }
      timeout = setTimeout(expire, maxDurationMs)
    },
    activeToken: () => trial && !trial.end ? trial.token : undefined,
    record(token: symbol | undefined, completedAt: number, duration: number, measurements: Measurements | undefined) {
      if (!trial || trial.end || trial.token !== token) return
      const elapsed = completedAt - trial.startedAt
      if (!Number.isFinite(elapsed) || elapsed < 0) return
      if (elapsed >= maxDurationMs) {
        stop('duration_limit')
        return
      }
      const bucket = Math.floor(elapsed / 100)
      const sample = bucket > trial.bucket
      const groupSize = 1 + (sample ? measuredJoints.length : 0)
      if (trial.rows.length + groupSize >= maxRows) {
        stop('row_limit')
        return
      }
      const frame = ++trial.frameCount
      trial.rows.push([
        'frame', elapsed, frame, undefined, undefined, measurements ? 'pose' : 'no_pose',
        undefined, undefined, duration >= 0 ? finite(duration) : undefined, undefined,
      ])
      if (sample) {
        trial.bucket = bucket
        const rows = trial.rows
        measuredJoints.forEach(({ key }, index) => {
          const result = measurements?.[index]
          const angle = result?.status === 'available' ? finite(result.degrees) : undefined
          const reason = result?.status === 'unavailable' ? result.reason
            : measurements ? 'non-finite-calculation' : 'no_pose'
          rows.push([
            'measurement', elapsed, frame, key, angle, angle === undefined ? 'unavailable' : 'available',
            angle === undefined ? reason : undefined, finite(result?.quality.minimumVisibility), undefined, undefined,
          ])
        })
      }
      if (trial.rows.length === maxRows - 1) stop('row_limit')
    },
    stop,
    clear() {
      clearTimeout(timeout)
      timeout = undefined
      trial = undefined
    },
    snapshot() {
      return {
        status: trial ? trial.end ? 'stopped' : 'recording' : 'idle',
        elapsedMs: trial ? trial.end?.elapsed ?? Math.min(maxDurationMs, now() - trial.startedAt) : 0,
        frameCount: trial?.frameCount ?? 0,
        rowCount: trial?.rows.length ?? 0,
        stopReason: trial?.end?.reason,
      } as const
    },
    exportCsv() {
      if (!trial?.end || !trial.frameCount) return
      const { trialId, testId, volunteerCode, movementCase, cameraView } = trial.metadata
      const { model, delegate, method } = trial.configuration
      const lines = trial.rows.map(([type, elapsed, frame, ...details]) => [
        type, trialId, testId, volunteerCode, elapsed, frame, movementCase, cameraView, model, delegate, method,
        ...details,
      ].map(escapeCsvCell).join(','))
      return { filename: `trial-${trialId}.csv`, csv: [header, ...lines].join('\r\n') + '\r\n' }
    },
  }
}

export function downloadTrialCsv(file: { csv: string; filename: string }) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([file.csv], { type: 'text/csv;charset=utf-8' }))
  try {
    link.href = url
    link.download = file.filename
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}
