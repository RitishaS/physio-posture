import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import DashboardPage from './DashboardPage'

it('waits for clinical records instead of rendering sample dashboard data', () => {
  const html = renderToStaticMarkup(<MemoryRouter><DashboardPage /></MemoryRouter>)
  expect(html).toContain('Welcome back')
  expect(html).toContain('Loading clinical records')
  expect(html).not.toMatch(/DEMO-|EXAMPLE-|Demo data only/)
})
