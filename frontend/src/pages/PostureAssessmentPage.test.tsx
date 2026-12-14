import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { it, expect } from 'vitest'
import DemoDataProvider from '../features/demo/DemoDataProvider'
import PostureAssessmentPage from './PostureAssessmentPage'

function preview(state?: unknown, empty = false) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[{ pathname: '/assessments/standing', state }]}>
      <DemoDataProvider initial={empty ? { patients: [], assessments: [] } : undefined}>
        <PostureAssessmentPage mode="Standing" />
      </DemoDataProvider>
    </MemoryRouter>)
}

it('requires manual patient selection on direct entry', () => {
  const html = preview()
  expect(html).toContain('Select a demo patient')
  expect(html).toMatch(/<option [^>]*selected=""[^>]*>Choose a patient/)
  expect(html.match(/<fieldset [^>]*disabled/g)).toHaveLength(3)
  expect(html).not.toContain('Patient not found')
  expect(html).toContain('href="/assessments"')
})

it.each(['DEMO-009', 'unknown', '', { id: 'DEMO-001' }])('rejects expired or invalid context %j', state => {
  const html = preview(state)
  expect(html).toContain('Patient not found')
  expect(html).toContain('Choose a patient')
  expect(html).not.toContain('Back to patient profile')
})

it('provides recovery for an empty dataset', () => {
  const html = preview(undefined, true)
  expect(html).toContain('href="/patients/new"')
  expect(html).not.toContain('<select')
})

it('shows only the chosen patient’s consent, safe defaults and no results', () => {
  const html = preview('DEMO-001')
  expect(html).toContain('Asha Mehta')
  expect(html).toContain('href="/patients/DEMO-001"')
  expect(html.match(/Not recorded/g)).toHaveLength(2)
  expect(html).toContain('Camera access')
  expect(html).toContain('Image snapshots')
  expect(html).toContain('0 selected')
  expect(html).toContain('Provisional')
  expect(html).toContain('Manual selection')
  expect(html).toContain('does not indicate abnormality')
  expect(html.match(/role="switch"/g)).toHaveLength(4)
  expect(html.match(/type="radio"/g)).toHaveLength(4)
  for (const color of ['#A855F7', '#22C55E', '#EF4444']) expect(html).toContain(color)
  expect(html).toMatch(/<button (?![^>]*disabled)[^>]*>Start Camera/)
  for (const label of ['Stop Camera', 'Capture Snapshot', 'Review Assessment']) {
    expect(html).toMatch(new RegExp('<button [^>]*disabled=""[^>]*>' + label))
  }
  expect(html).toMatch(/<video [^>]*hidden=""/)
  expect(html).toMatch(/<canvas [^>]*hidden=""/)
  expect(html).not.toMatch(/°|score/i)
})
