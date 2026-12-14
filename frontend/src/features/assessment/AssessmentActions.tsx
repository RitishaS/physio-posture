import { Link } from 'react-router'
import type { Ref } from 'react'

export default function AssessmentActions({ patientId, previewRef, onPreview }: {
  patientId?: string; previewRef: Ref<HTMLButtonElement>; onPreview: () => void
}) {
  return <footer className="assessment-actions">
    <div className="assessment-row">
      <Link to={patientId ? '/patients/' + patientId : '/assessments'} replace>Cancel Assessment</Link>
      <div className="assessment-buttons">
        <button ref={previewRef} type="button" disabled={!patientId} onClick={onPreview}>Preview Demo Review</button>
        <button disabled aria-describedby="action-help">Capture Snapshot</button>
        <button disabled aria-describedby="action-help">Review Assessment</button>
      </div>
    </div>
    <p id="action-help">Live camera preview is available for testing. Saving measurements and snapshots is unavailable.</p>
  </footer>
}
