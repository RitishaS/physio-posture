import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App'
import AppRoutes from './routes'
import DemoDataProvider from '../features/demo/DemoDataProvider'
import { createDemoData } from '../features/dashboard/dashboardData'

function page(path: string) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
}

describe('Physio AI navigation', () => {
  it.each(['/assessments', '/assessments/standing', '/assessments/sitting', '/clinician/standing', '/clinician/sitting'])(
    'removes the standalone assessment entry at %s', path => {
      const html = page(path)
      expect(html).toContain('<h1>Page not found</h1>')
      expect(html).not.toMatch(/Start Camera|<video/)
    },
  )

  it('keeps the clinical assessment URL tied to the requested patient', () => {
    const id = 'c915e72d-4c79-4d86-b345-f9dfdd4f5c2a'
    expect(page('/patients/' + id + '/assessment')).toContain('Loading patient assessment schedule')
  })

  it('opens the dashboard directly without a login form or link', () => {
    const html = page('/')
    expect(html).toContain('Physio <strong>AI</strong>')
    expect(html).toContain('Welcome back')
    expect(html).not.toMatch(/type="password"|href="\/login"/)
  })

  it('opens the clinician sign-in form at /login', () => {
    const html = page('/login')
    expect(html).toContain('Sign in to your physiotherapy workspace.')
    expect(html).toContain('Use your provisioned clinician account.')
    expect(html).toContain('type="password"')
  })

  it('lists Dashboard, Patients, History and Reports in the sidebar', () => {
    const html = page('/')
    const navigation = html.match(/<nav[^>]*>(.*?)<\/nav>/s)?.[1] ?? ''
    expect(Array.from(navigation.matchAll(/href="([^"]+)"/g), match => match[1]))
      .toEqual(['/', '/patients', '/history', '/reports'])
    const current = html.match(/<a [^>]*aria-current="page"[^>]*>/g)
    expect(current).toHaveLength(1)
    expect(current?.[0]).toContain('href="/"')
    expect(html).toContain('aria-controls="main-links" aria-expanded="false"')
    expect(html).not.toContain('class="nav-unavailable"')
  })

  it('opens Full Assessment directly from a patient profile and links back to that patient', () => {
    const patientPath = '/patients/DEMO-001'
    expect(page(patientPath)).toMatch(/href="\/patients\/DEMO-001\/assessment"[^>]*>Start Assessment/)
    const assessment = page(patientPath + '/assessment')
    expect(assessment).toContain('<h1>Pose Execution Session</h1>')
    expect(assessment).toContain('Asha Mehta')
    expect(assessment).toContain('class="back" href="' + patientPath + '"')
    expect(assessment).not.toContain('aria-label="Main"')
    expect(assessment).toContain('href="#main"')
    expect(assessment).toContain('Clinical validation pending')
  })

  it('marks History and offers twelve detail links', () => {
    const html = page('/history')
    expect(html.match(/href="\/history\/EXAMPLE-/g)).toHaveLength(12)
    expect(html.match(/<a [^>]*aria-current="page"[^>]*>/)?.[0]).toContain('href="/history"')
    expect(page('/')).toMatch(/href="\/history\/EXAMPLE-/)
    expect(page('/patients/DEMO-001')).toContain('href="/history/EXAMPLE-6"')
  })

  it('keeps missing fields explicit and handles missing records', () => {
    const html = page('/history/EXAMPLE-1')
    expect(html).toContain('href="/patients/DEMO-008"')
    expect(html).toContain('Camera view</dt><dd>Not recorded')
    expect(html).toContain('Measurements</dt><dd>Unavailable')
    expect(html).toMatch(/<button [^>]*disabled=""[^>]*>Generate Report/)
    expect(html).toContain('href="/reports/EXAMPLE-1"')
    expect(page('/history/unknown')).toContain('Assessment not found')
  })

  it('handles empty history and records without a patient', () => {
    const data = createDemoData(new Date())
    function render(path: string) {
      return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>
        <DemoDataProvider initial={{ patients: [], assessments: path === '/history' ? [] : data.assessments }}>
          <AppRoutes />
        </DemoDataProvider>
      </MemoryRouter>)
    }
    expect(render('/history')).toContain('No assessments yet')
    expect(render('/history/EXAMPLE-1')).toContain('Patient unavailable')
    expect(render('/history/EXAMPLE-1')).not.toContain('View Patient Profile')
    expect(render('/history/EXAMPLE-1')).not.toContain('Preview Demo Report')
  })

  it.each(['/reports', '/reports/EXAMPLE-1'])('marks only Reports active on %s', path => {
    const active = page(path).match(/<a [^>]*aria-current="page"[^>]*>/g)
    expect(active).toHaveLength(1)
    expect(active?.[0]).toContain('href="/reports"')
  })

  it('offers exactly twelve previews and no generated files', () => {
    const html = page('/reports')
    expect(html.match(/href="\/reports\/EXAMPLE-/g)).toHaveLength(12)
    expect(html.match(/>Preview only</g)).toHaveLength(12)
    expect(html).not.toContain('download=')
    expect(page('/history')).not.toContain('Preview Demo Report')
  })

  it('maps every preview to its own patient, mode and timestamp', () => {
    const data = createDemoData(new Date(2026, 11, 14, 15))
    for (const record of data.assessments) {
      const patient = data.patients.find(row => row.id === record.patientId)!
      const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/reports/' + record.id]}>
        <DemoDataProvider initial={data}><AppRoutes /></DemoDataProvider>
      </MemoryRouter>)
      const doc = html.match(/<article[^>]*>(.*?)<\/article>/s)?.[1] ?? ''
      for (const value of [patient.fullName, patient.id, record.id, record.assessedAt,
        record.mode === 'standing' ? 'Standing Posture' : 'Sitting Posture', 'Demo preview only',
        'Clinical validation pending', 'Camera view</dt><dd>Not recorded',
        'Measurement quality</dt><dd>Unavailable', 'Measurements</dt><dd>Unavailable',
        'Physiotherapist observations</h2><p>Not recorded']) expect(doc).toContain(value)
      expect(doc).not.toMatch(/<img|<video|<canvas|°|signature|score|<dd>0/i)
      expect(html).toContain('href="/history/' + record.id + '"')
      for (const action of ['Generate PDF', 'Download PDF', 'Print Report']) {
        expect(html).toMatch(new RegExp('<button [^>]*disabled=""[^>]*>' + action))
      }
    }
  })

  it('recovers safely when reports have missing records or patients', () => {
    const data = createDemoData(new Date())
    function render(path: string, empty = false) {
      return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>
        <DemoDataProvider initial={{ patients: [], assessments: empty ? [] : data.assessments }}>
          <AppRoutes />
        </DemoDataProvider>
      </MemoryRouter>)
    }
    expect(render('/reports', true)).toContain('No assessments available for preview')
    expect(render('/reports')).not.toContain('Preview Demo Report')
    expect(render('/reports/EXAMPLE-1')).toContain('Patient unavailable')
    expect(render('/reports/EXAMPLE-1')).not.toContain('<article')
    expect(page('/reports/unknown')).toContain('Assessment not found')
    expect(page('/reports/unknown')).toContain('Back to Reports')
  })

  it.each(['/patients', '/patients/new', '/patients/DEMO-001', '/patients/DEMO-001/edit'])('marks Patients on %s', path => {
    const html = page(path)
    const active = html.match(/<a [^>]*aria-current="page"[^>]*>/g)
    expect(active).toHaveLength(1)
    expect(active?.[0]).toContain('href="/patients"')
    if (path.includes('DEMO-')) expect(html).toContain('Do not enter real patient information')
    else expect(html).not.toContain('Do not enter real patient information')
    expect(html).toContain('Clinical validation pending')
  })

  it.each(['/missing', '/assessments/missing'])('offers recovery on unknown path %s', path => {
    const html = page(path)
    expect(html).toContain('<h1>Page not found</h1>')
    expect(html).toContain('Back to dashboard')
    expect(html).toContain('class="back" href="/"')
    expect(html).not.toContain('aria-current="page"')
  })

  it.each(['/', '/patients', '/missing'])(
    'keeps navigation, skip target and clinical notice on %s', path => {
      const html = page(path)
      expect(html).toContain('aria-label="Main"')
      expect(html).toContain('href="#main"')
      expect(html).toContain('<main id="main"')
      expect(html).toContain('Clinical validation pending')
      expect(html).not.toMatch(/register|sign up/i)
      expect(html).not.toContain('<video')
    },
  )
})
