import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { assessments, type ApprovedReference } from '../self-assessment/selfAssessment'
import ReferenceMedia from './ReferenceMedia'

function render(reference?: ApprovedReference, poseName = 'Cobra Pose') {
  return renderToStaticMarkup(<ReferenceMedia poseName={poseName} reference={reference} />)
}

it('shows the local Cobra and Bridge videos with controls', () => {
  const cobra = assessments.get('cobra')!
  const bridge = assessments.get('bridge')!
  const html = render(cobra.approvedReference, cobra.name)
  expect(html).toContain('aria-label="Cobra Pose reference video"')
  expect(html).toMatch(/<video src="\/[^"]*cobra\.mp4" controls=""/)
  const bridgeHtml = render(bridge.approvedReference, bridge.name)
  expect(bridgeHtml).toContain('aria-label="Bridge Pose reference video"')
  expect(bridgeHtml).toMatch(/<video src="\/[^"]*bridge\.mp4" controls=""/)
})

it('renders a placeholder when no reference media has been provided', () => {
  const html = render({ instructions: 'Configured instructions' })
  expect(html).toContain('Reference media unavailable')
  expect(html).toContain('No approved image or video has been added.')
  expect(html).not.toMatch(/<img|<video/)
})

it('renders either an image or a video with its optional captions', () => {
  expect(render({ image: '/references/cobra.jpg' })).toContain('alt="Cobra Pose reference image"')
  const video = render({ video: '/references/cobra.webm', captions: '/references/cobra.vtt' })
  expect(video).toContain('<video src="/references/cobra.webm" controls=""')
  expect(video).toContain('preload="metadata"')
  expect(video).toContain('src="/references/cobra.vtt"')
  expect(video).not.toContain('autoPlay')
})

it('offers both formats when both assets are configured', () => {
  const html = render({ image: '/references/cobra.jpg', video: '/references/cobra.webm' })
  expect(html).toMatch(/aria-pressed="true"[^>]*>Image/)
  expect(html).toMatch(/aria-pressed="false"[^>]*>Video/)
})

it.each(['https://example.test/reference.png', '//example.test/reference.png', '/\n/example.test/reference.png',
  '/\\example.test/reference.png'])('leaves nonlocal media unavailable for %j', image => {
  expect(render({ image })).not.toContain('<img')
})
