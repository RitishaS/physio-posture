import { measuredJoints } from './jointMeasurements'
import type { measurePostureDeviations } from './postureDeviation'

export const visualizationModes = [
  { value: 'general', label: 'General Movement' },
  { value: 'standing', label: 'Standing Posture' },
  { value: 'sitting', label: 'Sitting Posture' },
] as const

export const visualizationViews = [
  { value: 'front', label: 'Front' },
  { value: 'rear', label: 'Back' },
  { value: 'left_side', label: 'Left Side' },
  { value: 'right_side', label: 'Right Side' },
] as const

export type VisualizationMode = typeof visualizationModes[number]['value']
export type VisualizationView = typeof visualizationViews[number]['value'] | ''

interface VisualizationPolicy {
  joints: readonly typeof measuredJoints[number]['key'][]
  deviations: readonly (keyof ReturnType<typeof measurePostureDeviations>)[]
}

const fullOverlay: VisualizationPolicy = {
  joints: measuredJoints.map(({ key }) => key),
  deviations: ['shoulder', 'hip', 'trunk'],
}
const frontalOverlay: VisualizationPolicy = { joints: [], deviations: fullOverlay.deviations }
const unselectedOverlay: VisualizationPolicy = { joints: [], deviations: [] }
const sideOverlays = {
  left_side: { joints: ['leftKnee'], deviations: ['trunk'] },
  right_side: { joints: ['rightKnee'], deviations: ['trunk'] },
} as const satisfies Record<string, VisualizationPolicy>

export function getVisualizationPolicy(mode: VisualizationMode, view: VisualizationView): VisualizationPolicy {
  if (mode === 'general') return fullOverlay
  if (!view) return unselectedOverlay
  if (view === 'front' || view === 'rear') return frontalOverlay
  return sideOverlays[view]
}
