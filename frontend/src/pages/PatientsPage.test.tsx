import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import AppRoutes from '../app/routes'

function page(path: string) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>
    <AppRoutes />
  </MemoryRouter>)
}

it.each(['/demo/patients', '/demo/patients/new'])('no longer serves a browser-only directory at %s', path => {
  expect(page(path)).toContain('Page not found')
})
it('opens the clinical directory and registration without exposing demo patient data', () => {
  const directory = page('/patients')
  expect(directory).toContain('Search by patient name or ID')
  expect(directory).toContain('Assessment history')
  expect(directory).not.toContain('DEMO-001')
  const registration = page('/patients/new')
  expect(registration).toContain('Loading patient form')
  expect(registration).not.toContain('Demo data only')
})
it.each(['/patients/unknown', '/patients/unknown/edit', '/patients/DEMO-001',
  '/patients/DEMO-001/edit', '/patients/DEMO-001/self-assessment', '/patients/DEMO-001/assessment'])(
  'rejects a record ID outside the clinical API contract on %s', path => {
  expect(page(path)).toContain('Patient not found')
})
