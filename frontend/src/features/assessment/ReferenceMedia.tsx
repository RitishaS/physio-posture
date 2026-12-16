import { useState } from 'react'
import type { ApprovedReference } from '../self-assessment/selfAssessment'

type MediaKind = 'image' | 'video'

function localReference(path?: string) {
  // Reference assets use the application's origin and never point to uploads or live camera feeds.
  const source = path?.trim()
  return source && /^\/(?!\/)[^\\\t\r\n]*$/.test(source) ? source : undefined
}

export default function ReferenceMedia({ poseName, reference }: { poseName: string; reference?: ApprovedReference }) {
  const [selected, setSelected] = useState<MediaKind>('image')
  const [failed, setFailed] = useState<MediaKind[]>([])
  const variants = [
    { kind: 'image', label: 'Image', source: localReference(reference?.image) },
    { kind: 'video', label: 'Video', source: localReference(reference?.video) },
  ] as const
  const configured = variants.filter(option => option.source)
  const available = configured.filter(option => !failed.includes(option.kind))
  const active = available.find(option => option.kind === selected) ?? available[0]
  const captions = localReference(reference?.captions)

  return <section className="execution-media" aria-label="Reference media">
    <h3>Reference media</h3>
    {configured.length > 1 && <div className="assessment-buttons execution-media-options" aria-label="Reference format" role="group">
      {configured.map(option => <button key={option.kind} type="button" aria-pressed={active?.kind === option.kind}
        disabled={failed.includes(option.kind)} onClick={() => setSelected(option.kind)}>{option.label}</button>)}
    </div>}
    {active ? <div className="execution-media-frame">
      {active.kind === 'image' ? <img src={active.source} alt={`${poseName} reference image`}
        onError={() => setFailed(previous => [...previous, 'image'])} /> :
        <video src={active.source} controls playsInline preload="metadata" aria-label={`${poseName} reference video`}
          onError={() => setFailed(previous => [...previous, 'video'])}>
          {captions && <track kind="captions" label="Captions" src={captions} />}
        </video>}
    </div> : <div className="execution-media-placeholder" role="status">
      <span className="execution-media-symbol" aria-hidden="true" />
      <strong>Reference media unavailable</strong>
      <p>{configured.length ? 'The configured reference could not be loaded.' : 'No approved image or video has been added.'}</p>
    </div>}
  </section>
}
