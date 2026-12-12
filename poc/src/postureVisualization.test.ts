import { describe, expect, it } from 'vitest'
import { getVisualizationPolicy, visualizationModes } from './postureVisualization'
import type { VisualizationView } from './postureVisualization'

const views = ['', 'front', 'rear', 'left_side', 'right_side'] as const
const allJoints = ['leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftKnee', 'rightKnee']
const allDeviations = ['shoulder', 'hip', 'trunk']
const posturePolicies = {
  '': { joints: [], deviations: [] },
  front: { joints: [], deviations: allDeviations },
  rear: { joints: [], deviations: allDeviations },
  left_side: { joints: ['leftKnee'], deviations: ['trunk'] },
  right_side: { joints: ['rightKnee'], deviations: ['trunk'] },
} satisfies Record<VisualizationView, { joints: string[]; deviations: string[] }>

describe('Posture visualization visibility', () => {
  it.each(visualizationModes.flatMap(({ value }) => views.map((view) => [value, view] as const)))(
    'selects the display layers for %s with view "%s"',
    (mode, view) => {
      expect(getVisualizationPolicy(mode, view)).toEqual(
        mode === 'general' ? { joints: allJoints, deviations: allDeviations } : posturePolicies[view],
      )
    },
  )
})
