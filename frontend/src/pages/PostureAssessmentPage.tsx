import AssessmentLayout from '../features/assessment/AssessmentLayout'
import { sitting, standing } from '../features/assessment/assessmentConfig'

export default function PostureAssessmentPage({ mode }: { mode: 'Standing' | 'Sitting' }) {
  return <AssessmentLayout key={mode} config={mode === 'Standing' ? standing : sitting} />
}
