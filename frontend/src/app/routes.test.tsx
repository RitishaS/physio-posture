import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import App from './App'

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
    expect(html).toContain('type="submit">Sign In')
    expect(html).toContain('type="password"')
  })

  it.each(['/signup', '/sign-up', '/register', '/registration', '/clinician/register'])(
    'has no public account registration page at %s', path => {
      const html = page(path)
      expect(html).toContain('<h1>Page not found</h1>')
      expect(html).not.toContain('type="password"')
    },
  )

  it('lists Dashboard, Patients, History and Reports in the sidebar', () => {
    const html = page('/')
    const navigation = html.match(/<nav[^>]*>(.*?)<\/nav>/s)?.[1] ?? ''
    expect(Array.from(navigation.matchAll(/href="([^"]+)"/g), match => match[1]))
      .toEqual(['/', '/patients', '/history', '/reports'])
    const current = html.match(/<a [^>]*aria-current="page"[^>]*>/g)
    expect(current).toHaveLength(1)
    expect(current?.[0]).toContain('href="/"')
    expect(html).toContain('aria-controls="main-links" aria-expanded="false"')
    expect(html).toContain('aria-label="Physiotherapist profile"')
    expect(html).toContain('Physiotherapist Profile')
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

  it('loads history from clinical records instead of showing sample rows', () => {
    const html = page('/history')
    expect(html).toContain('Loading clinical records')
    expect(html).not.toMatch(/EXAMPLE-|Demo data only|Preview Demo Report/)
    expect(html.match(/<a [^>]*aria-current="page"[^>]*>/)?.[0]).toContain('href="/history"')
  })

  it.each(['/reports', '/reports/EXAMPLE-1'])('marks only Reports active on %s', path => {
    const active = page(path).match(/<a [^>]*aria-current="page"[^>]*>/g)
    expect(active).toHaveLength(1)
    expect(active?.[0]).toContain('href="/reports"')
  })

  it('loads reports from clinical records without sample previews', () => {
    const html = page('/reports')
    expect(html).toContain('Loading clinical records')
    expect(html).not.toMatch(/EXAMPLE-|Demo preview only|Preview Demo Report/)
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
