import { standingDisplayCatalogue, type StandingView } from '../../../../shared/standing/observations'
import { channelKey } from '../../../../shared/pose/standingVisualization'

export type SelectionAction = { type: 'clear' } | { type: 'all'; view: StandingView } |
  { type: 'toggle'; view: StandingView; key: string }

export function standingSelection(selected: readonly string[], action: SelectionAction): readonly string[] {
  if (action.type === 'clear') return selected.length ? [] : selected
  const keys = standingDisplayCatalogue(action.view).map(channelKey)
  if (action.type === 'all') return keys
  if (!keys.includes(action.key)) return selected
  return keys.filter(key => key === action.key ? !selected.includes(key) : selected.includes(key))
}
