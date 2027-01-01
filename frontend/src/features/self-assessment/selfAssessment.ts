import catalog from '../../../../backend/app/schemas/static_posture_catalog.json'
import cobraVideo from '../../../../shared/pose/references/cobra.mp4'
import bridgeVideo from '../../../../shared/pose/references/bridge.mp4'

interface Option { id: string; name: string }
export interface ApprovedReference {
  image?: string
  video?: string
  captions?: string
  instructions?: string
}
interface AssessmentOption extends Option {
  instructions?: string
  approvedReference?: ApprovedReference
}

export const staticPosture: {
  category: string
  name: string
  groups: { name: string; assessments: AssessmentOption[] }[]
  flexibilityTypes: Option[]
} = catalog

export const assessments = new Map(staticPosture.groups.flatMap(group => group.assessments)
  .map(assessment => [assessment.id, assessment.id === 'bridge'
    ? { ...assessment, approvedReference: {
      ...assessment.approvedReference, video: bridgeVideo,
      instructions: 'Confirm the raised Bridge position before the timed hold begins. Keep the near shoulder, hip, knee and foot visible.',
    } }
    : assessment.id === 'cobra'
    ? { ...assessment, approvedReference: { ...assessment.approvedReference, video: cobraVideo } }
    : assessment] as const))
export const assessmentNames = new Map([...assessments].map(([id, { name }]) => [id, name]))

export interface AssessmentStep {
  assessment_id: string
  sequence: number
  duration_seconds: number
  flexibility_type: string | null
}

export interface SelfAssessmentConfig {
  revision: number
  steps: AssessmentStep[]
}

export const emptyConfig: SelfAssessmentConfig = { revision: 0, steps: [] }

export const maxDurationSeconds = 2_147_483_647

export function validDuration(value: number) {
  return Number.isInteger(value) && value > 0 && value <= maxDurationSeconds
}

export function moveStep<T>(rows: T[], current: number, next: number): T[] {
  if (!Number.isInteger(next) || next < 0 || next >= rows.length || next === current) return rows
  const reordered = [...rows]
  const [row] = reordered.splice(current, 1)
  reordered.splice(next, 0, row)
  return reordered
}
