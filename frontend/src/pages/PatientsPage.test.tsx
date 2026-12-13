import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import DemoDataProvider from '../features/demo/DemoDataProvider'
import AppRoutes from '../app/routes'

function page(path: string, empty = false) {
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>
    <DemoDataProvider initial={empty ? { patients: [], assessments: [] } : undefined}>
      <AppRoutes />
    </DemoDataProvider>
  </MemoryRouter>)
}

it('renders the accessible patient directory or a dedicated empty state', () => {
  const html = page('/patients')
  expect(html.match(/scope="row"/g)).toHaveLength(8)
  expect(html.match(/scope="col"/g)).toHaveLength(5)
  expect(html).toContain('Search by patient name or ID')
  expect(page('/patients', true)).toContain('No patients yet')
})
it('uses seven labeled fields and prepopulates edits', () => {
  for (const path of ['/patients/new', '/patients/DEMO-001/edit']) {
    const html = page(path)
    expect(html.match(/<label for=/g)).toHaveLength(7)
    expect(html.match(/required=""/g)).toHaveLength(2)
    expect(html).not.toMatch(/password|type="file"|<video/)
  }
  expect(page('/patients/DEMO-001/edit')).toContain('value="Asha Mehta"')
})
it('shows read-only demo consent and the correct history', () => {
  const html = page('/patients/DEMO-001')
  expect(html.match(/Not recorded/g)).toHaveLength(2)
  expect(html.match(/scope="row"/g)).toHaveLength(2)
  expect(html).not.toMatch(/<input|<video|score|diagnosis|°/i)
})
it.each(['/patients/unknown', '/patients/unknown/edit'])('recovers safely on %s', path => {
  expect(page(path)).toContain('Patient not found')
})
