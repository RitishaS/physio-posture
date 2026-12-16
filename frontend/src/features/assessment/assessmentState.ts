import type { AssessmentConfig, Measurement, Preference, View } from './assessmentConfig'

export interface AssessmentState {
  view: View
  preferences: Record<Preference, boolean>
  selected: readonly Measurement[]
}

export const initialState: AssessmentState = {
  view: 'front',
  preferences: { skeleton: true, landmarks: false, reference: false, deviation: false, mirror: false },
  selected: [],
}

export type Action =
  | { type: 'view'; view: View }
  | { type: 'toggle'; key: Preference }
  | { type: 'measurement'; key: Measurement }
  | { type: 'all' | 'clear' }

export function assessmentReducer(config: AssessmentConfig, state: AssessmentState, action: Action): AssessmentState {
  const available = config.options[state.view]
  switch (action.type) {
    case 'view':
      return { ...state, view: action.view,
        selected: state.selected.filter(key => config.options[action.view].includes(key)) }
    case 'toggle':
      return { ...state, preferences: { ...state.preferences, [action.key]: !state.preferences[action.key] } }
    case 'measurement':
      if (!available.includes(action.key)) return state
      return { ...state, selected: available.filter(key =>
        key === action.key ? !state.selected.includes(key) : state.selected.includes(key)) }
    case 'all':
      return { ...state, selected: available }
    case 'clear':
      return { ...state, selected: [] }
  }
}
