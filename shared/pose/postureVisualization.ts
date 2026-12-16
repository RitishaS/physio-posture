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

const bilateral = {
  markers: [7, 8, 11, 12, 23, 24, 25, 26, 27, 28],
  connections: [[23, 25], [25, 27], [24, 26], [26, 28]],
  bilateral: true,
} as const

interface VisualizationPolicy {
  skeleton?: {
    markers: readonly number[]
    connections: readonly (readonly [number, number])[]
    bilateral: boolean
  }
  joints: readonly typeof measuredJoints[number]['key'][]
  deviations: readonly (keyof ReturnType<typeof measurePostureDeviations>)[]
}

const fullOverlay: VisualizationPolicy = {
  joints: measuredJoints.map(({ key }) => key),
  deviations: ['shoulder', 'hip', 'trunk'],
}
const frontalOverlay: VisualizationPolicy = { skeleton: bilateral, joints: [], deviations: fullOverlay.deviations }
const unselectedOverlay: VisualizationPolicy = { skeleton: bilateral, joints: [], deviations: [] }
const sideOverlays = {
  left_side: {
    joints: [], deviations: ['trunk'],
    skeleton: { markers: [7, 11, 23, 25, 27], connections: [[7, 11], [23, 25], [25, 27]], bilateral: false },
  },
  right_side: {
    joints: [], deviations: ['trunk'],
    skeleton: { markers: [8, 12, 24, 26, 28], connections: [[8, 12], [24, 26], [26, 28]], bilateral: false },
  },
} as const satisfies Record<string, VisualizationPolicy>

export function getVisualizationPolicy(mode: VisualizationMode, view: VisualizationView): VisualizationPolicy {
  if (mode === 'general') return fullOverlay
  if (!view) return unselectedOverlay
  if (view === 'front' || view === 'rear') return frontalOverlay
  return sideOverlays[view]
}
