import { expect, it } from 'vitest'
import { standing, type View } from './assessmentConfig'
import { assessmentReducer, initialState, type AssessmentState, type Action } from './assessmentState'

const step = (state: AssessmentState, action: Action) => assessmentReducer(standing, state, action)
const views: View[] = ['front', 'back', 'left', 'right']
const bilateral = (view: View) => view === 'front' || view === 'back'

it.each(views.flatMap(from => views.map(to => [from, to] as const)))('filters selections from %s to %s', (from, to) => {
  const start = step({ ...initialState, view: from }, { type: 'all' })
  expect(start.selected).toEqual(bilateral(from) ? ['shoulder', 'hip', 'trunk'] : ['trunk'])
  const end = step(start, { type: 'view', view: to })
  expect(end.selected).toEqual(bilateral(from) && bilateral(to) ? ['shoulder', 'hip', 'trunk'] : ['trunk'])
  expect(step(end, { type: 'view', view: from }).selected).toEqual(end.selected)
  expect(step({ ...start, selected: [] }, { type: 'view', view: to }).selected).toEqual([])
})

it('isolates preferences from measurements and keeps anatomical sides unchanged', () => {
  expect(initialState).toEqual({ view: 'front', selected: [],
    preferences: { skeleton: true, landmarks: false, reference: false, deviation: false, mirror: false } })
  let state = step(initialState, { type: 'measurement', key: 'hip' })
  state = step(state, { type: 'measurement', key: 'shoulder' })
  expect(state.selected).toEqual(['shoulder', 'hip'])
  state = step(state, { type: 'measurement', key: 'hip' })
  expect(state.selected).toEqual(['shoulder'])
  state = step(state, { type: 'view', view: 'left' })
  expect(state.selected).toEqual([])
  expect(step(state, { type: 'measurement', key: 'hip' })).toBe(state)
  state = step(state, { type: 'all' })
  for (const key of ['skeleton', 'landmarks', 'reference', 'deviation', 'mirror'] as const) {
    const previous = state
    state = step(state, { type: 'toggle', key })
    expect(state.preferences).toEqual({ ...previous.preferences, [key]: !previous.preferences[key] })
    expect(state.view).toBe('left')
    expect(state.selected).toEqual(['trunk'])
  }
  expect(step(state, { type: 'clear' })).toEqual({ ...state, selected: [] })
})
