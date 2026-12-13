import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import DemoDataProvider, { useDemoData } from './DemoDataProvider'

function Counts() {
  const { data } = useDemoData()
  return <span>{data.patients.length}/{data.assessments.length}</span>
}

it('shares one dataset and accepts an empty demo', () => {
  expect(renderToStaticMarkup(<DemoDataProvider><Counts /><Counts /></DemoDataProvider>))
    .toBe('<span>8/12</span><span>8/12</span>')
  expect(renderToStaticMarkup(<DemoDataProvider initial={{ patients: [], assessments: [] }}>
    <Counts />
  </DemoDataProvider>)).toBe('<span>0/0</span>')
})
