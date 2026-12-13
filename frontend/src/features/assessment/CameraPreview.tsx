import { views, type View } from './assessmentConfig'

export default function CameraPreview({ view }: { view: View }) {
  return <section className="camera-area" aria-label="Camera preview">
    <div className="camera-surface">
      <span>{views[view]} view</span>
      <svg width="36" height="36" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 3l18 18M8 5h6a2 2 0 0 1 2 2v3l5-3v10l-3-2M15 18H5a2 2 0 0 1-2-2V7" />
      </svg>
      <h2>Camera off</h2>
      <p id="camera-help">Camera integration is pending.</p>
    </div>
    <div className="assessment-row">
      <div className="assessment-buttons">
        <button disabled aria-describedby="camera-help">Start Camera</button>
        <button disabled aria-describedby="camera-help">Stop Camera</button>
      </div>
      <p>Camera: Off · Pose detection: Unavailable</p>
    </div>
  </section>
}
