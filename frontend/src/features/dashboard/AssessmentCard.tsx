import { Link } from 'react-router'
import { postureNames, type AssessmentMode } from './dashboardData'

const paths = {
  standing: 'M5 14l2-5q5-2 10 0l2 5M10 10v5l-1 7m5-12v5l1 7m-5-7h4',
  sitting: 'M12 9v5h7v7h3M5 8v10h10M7 18v4m6-4v4',
}

export default function AssessmentCard({ mode, patientId }: { mode: AssessmentMode; patientId?: string }) {
  return (
    <Link className="posture-link dashboard-surface" to={'/assessments/' + mode} state={patientId}>
      <svg className="posture-icon" width="48" height="48" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="4" r="2" />
        <path d={paths[mode]} />
      </svg>
      <span>{postureNames[mode]} Posture<small>Open assessment</small></span>
      <span aria-hidden="true">→</span>
    </Link>
  )
}
