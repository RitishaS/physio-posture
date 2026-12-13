import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { expect, it } from 'vitest'
import DashboardPage from './DashboardPage'
import DemoDataProvider from '../features/demo/DemoDataProvider'
import { createDemoData, type DashboardData } from '../features/dashboard/dashboardData'

function render(data?: DashboardData) {
  return renderToStaticMarkup(<MemoryRouter><DemoDataProvider initial={data}><DashboardPage /></DemoDataProvider></MemoryRouter>)
}

it('identifies demo data and derives visible metrics from supplied records', () => {
  const data = createDemoData(new Date())
  const html = render({ ...data, assessments: data.assessments.slice(0, 2) })
  expect(html).toContain('Welcome back')
  expect(html).toContain('Demo data only')
  expect(html).toContain('Total patients</dt><dd>8')
  expect(html).toContain('Total assessments</dt><dd>2')
  expect(html).toContain('Today&#x27;s assessments')
  expect(html).not.toMatch(/score|diagnosis|°|<video/i)
})

it('links the selector, both previews and Add Patient', () => {
  const html = render()
  expect(html).toContain('href="/assessments"')
  expect(html).toContain('New assessment')
  expect(html).toMatch(/href="\/patients\/new"[^>]*>Add Patient/)
  expect(html).toContain('Preview only')
  for (const mode of ['standing', 'sitting']) {
    expect(html).toContain('href="/assessments/' + mode + '"')
  }
  expect(html.match(/Open assessment/g)).toHaveLength(2)
})

it('keeps table headers, machine-readable times and five recent rows', () => {
  const html = render()
  expect(html).toContain('<table aria-labelledby="recent-title"')
  expect(html.match(/scope="col"/g)).toHaveLength(3)
  expect(html.match(/scope="row"/g)).toHaveLength(5)
  expect(html.match(/<time dateTime=/gi)).toHaveLength(5)
})

it('handles empty patient and history states', () => {
  const html = render({ patients: [], assessments: [] })
  expect(html).toContain('No patients yet.')
  expect(html).toContain('No assessments yet.')
  expect(html.match(/<dd>0<\/dd>/g)).toHaveLength(3)
  expect(html).not.toContain('<table')
})
