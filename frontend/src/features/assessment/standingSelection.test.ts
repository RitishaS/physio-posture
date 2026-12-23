import { expect, it } from 'vitest'
import { standingDisplayCatalogue } from '../../../../shared/standing/observations'
import { channelKey } from '../../../../shared/pose/standingVisualization'
import { standingSelection } from './standingSelection'

it.each(['anterior', 'posterior', 'left-lateral', 'right-lateral'] as const)(
  'bulk selection uses only physical channels for %s', view => {
    const keys = standingDisplayCatalogue(view).map(channelKey)
    const all = standingSelection([], { type: 'all', view })
    expect(all).toEqual(keys)
    expect(new Set(all).size).toBe(view.endsWith('lateral') ? 5 : 8)
    expect(standingSelection(all, { type: 'all', view })).toEqual(all)
    expect(standingSelection(all, { type: 'clear' })).toEqual([])
  })

it('keeps both knees independent, ordered and free of aliases and other views', () => {
  const keys = standingDisplayCatalogue('anterior').filter(r => r.proxy === 'hip-knee-ankle').map(channelKey)
  const toggle = (state: readonly string[], key: string) =>
    standingSelection(state, { type: 'toggle', view: 'anterior', key })
  const right = toggle([], keys[1])
  expect(right).toEqual([keys[1]])
  expect(toggle(right, keys[0])).toEqual(keys)
  expect(toggle(keys, keys[1])).toEqual([keys[0]])
  expect(toggle(keys, 'anterior/A12/left')).toBe(keys)
  expect(toggle(keys, 'posterior/P10/right')).toBe(keys)
  expect(toggle(keys, 'unknown')).toBe(keys)
})
