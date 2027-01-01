import type { AssessmentStep } from '../self-assessment/selfAssessment'
import { standing, type Measurement, type View } from './assessmentConfig'
import { getPostureLandmarks, measurePostureDeviations } from '../../../../shared/pose/postureDeviation'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import { cobraMeasurements } from '../../../../shared/pose/cobraMeasurements'
import { bridgeMeasurements } from '../../../../shared/pose/bridgeMeasurements'
import { decimal } from './standingMeasurementPresentation'

export type ExecutionStatus = 'in_progress' | 'completed' | 'stopped'
export type StepStatus = 'pending' | 'completed' | 'skipped'
export type PreviewAngles = Partial<Record<Measurement, number>>

export interface AssessmentStepResult extends AssessmentStep {
  status: StepStatus
  elapsed_seconds: number
  detected_samples: number
  missing_samples: number
  landmark_count: number
  quality_status: 'unverified'
  result_valid: false
  unavailable_reason: 'not-assessed' | 'protocol-unapproved' | 'no-person-detected' | 'skipped'
  attempts: number
  observation: string
  standing_measurements?: import('./standingPersistence').StandingSnapshot
  cobra_measurements?: import('./cobraLive').CobraSnapshot
  bridge_measurements?: import('./bridgeLive').BridgeSnapshot
  preview_angles: PreviewAngles
}

export interface AssessmentExecution {
  id: string
  patient_id: string
  category: string
  config_revision: number
  steps: AssessmentStep[]
  results: AssessmentStepResult[]
  status: ExecutionStatus
  revision: number
  created_at: string
  updated_at: string
  finalized: boolean
  reviewed_by: string | null
}

export function savedBridgeReadings(saved: AssessmentStepResult['bridge_measurements']) {
  return bridgeMeasurements.map(({ id, label }) => {
    const median = saved?.medians[id]
    return {
      label,
      value: median == null ? 'Not Recorded' : decimal(median) + '°',
      details: saved ? `${saved.side} side · Rolling median · Unvalidated 2D measurement` : undefined,
    }
  })
}

export function savedCobraReadings(saved: AssessmentStepResult['cobra_measurements']) {
  return cobraMeasurements.map(({ id, label }) => {
    const median = saved?.medians[id]
    return {
      label,
      value: median == null ? 'Not Recorded' : decimal(median) + '°',
      details: saved ? `${saved.side} side · Rolling median · Unverified` : undefined,
    }
  })
}

export interface PreviousPoseResult {
  recorded_at: string
  result: AssessmentStepResult
}

const postureViews = new Map<string, View>([
  ['posture-anterior', 'front'], ['posture-posterior', 'back'],
  ['posture-left', 'left'], ['posture-right', 'right'],
])

export function isCervical(id: string) {
  return id.startsWith('sitting-cervical-')
}

export const cervicalAvailability = 'Unavailable until cervical ROM measurement is implemented.'

export function executionView(assessmentId: string) {
  return postureViews.get(assessmentId)
}

export function readPreviewAngles(view: View | undefined, pose: DetectedPose | undefined, width: number, height: number) {
  const values: PreviewAngles = {}
  if (!view || !pose) return values
  const geometry = measurePostureDeviations(getPostureLandmarks(pose.landmarks), width, height)
  for (const key of standing.options[view]) {
    const angle = geometry[key]?.degrees
    if (angle !== undefined) values[key] = angle
  }
  return values
}

export function elapsedAt(before: number, startedAt: number, now: number, duration: number) {
  return Math.min(duration, before + (now - startedAt) / 1000)
}

export const unavailableReasons = {
  'not-assessed': 'Assessment incomplete.',
  'protocol-unapproved': 'Approved measurement and quality criteria are pending.',
  'no-person-detected': 'Tracking was interrupted or missing during the timed hold.',
  skipped: 'The assessment was skipped.',
} satisfies Record<AssessmentStepResult['unavailable_reason'], string>

export function initialExecutionResults(steps: readonly AssessmentStep[]): AssessmentStepResult[] {
  return steps.map(step => ({
    ...step,
    status: 'pending',
    elapsed_seconds: 0,
    detected_samples: 0,
    missing_samples: 0,
    landmark_count: 0,
    quality_status: 'unverified',
    result_valid: false,
    unavailable_reason: 'not-assessed',
    attempts: 0,
    observation: '',
    preview_angles: {},
  }))
}

export function executionProgress(results: readonly AssessmentStepResult[]) {
  const completed = results.filter(result => result.status === 'completed').length
  const skipped = results.filter(result => result.status === 'skipped').length
  const remaining = results.filter(result => result.status === 'pending').length
  return { completed, skipped, remaining, total: results.length }
}
