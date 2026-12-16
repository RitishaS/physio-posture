import { useEffect, useRef, type ReactNode } from 'react'
import { views, type View } from './assessmentConfig'
import { standingViewGuide, type StandingTrace } from './standingTrace'

function TraceDiagram({ trace, label }: { trace: StandingTrace; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    context.setTransform(2, 0, 0, 2, 0, 0)
    context.clearRect(0, 0, 200, 310)
    context.lineCap = 'round'
    for (const [segments, color, width] of [[[trace.guide], '#287D57', 2], [trace.segments, '#7847BC', 3]] as const) {
      context.strokeStyle = color
      context.lineWidth = width
      context.beginPath()
      for (const [a, b] of segments) {
        context.moveTo(a.x, a.y)
        context.lineTo(b.x, b.y)
      }
      context.stroke()
    }
    context.fillStyle = '#7847BC'
    context.strokeStyle = '#FFFFFF'
    context.lineWidth = 2
    for (const { x, y } of trace.points) {
      context.beginPath()
      context.arc(x, y, 4, 0, Math.PI * 2)
      context.fill()
      context.stroke()
    }
  }, [trace])
  return <canvas className="standing-trace" ref={canvas} width={400} height={620} role="img" aria-label={label} />
}

export default function StandingComparison({ view, previous, onClear, children }: {
  view: View; previous?: StandingTrace; onClear: () => void; children: ReactNode
}) {
  const name = views[view]
  return <section className="standing-comparison" aria-label="Standing posture comparison">
    <div className="standing-comparison-grid">
      <div className="standing-card standing-previous">
        <h2>Previous pose</h2>
        {previous ? <TraceDiagram trace={previous} label={`Previous ${name.toLowerCase()} pose trace`} /> :
          <p className="standing-empty">Capture a trace from the live {name.toLowerCase()} view to compare.</p>}
        {previous && <div className="assessment-buttons"><button type="button" onClick={onClear}>Clear previous pose</button></div>}
      </div>
      <div className="standing-card standing-current">
        <h2>Live {name.toLowerCase()} view</h2>
        {children}
      </div>
      <div className="standing-card standing-reference">
        <h2>Camera alignment guide</h2>
        <TraceDiagram trace={standingViewGuide(view)} label={`${name} view camera alignment diagram`} />
        <p>Use the vertical line to orient the camera. Compare traces taken from the same view.</p>
      </div>
    </div>
  </section>
}
