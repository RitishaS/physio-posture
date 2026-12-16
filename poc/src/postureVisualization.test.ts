import { describe, expect, it } from 'vitest'
import { getVisualizationPolicy, visualizationModes } from '../../shared/pose/postureVisualization'
import type { VisualizationView } from '../../shared/pose/postureVisualization'

const views = ['', 'front', 'rear', 'left_side', 'right_side'] as const
const allJoints = ['leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow', 'leftKnee', 'rightKnee']
const allDeviations = ['shoulder', 'hip', 'trunk']
const posturePolicies = {
  '': { joints: [], deviations: [] },
  front: { joints: [], deviations: allDeviations },
  rear: { joints: [], deviations: allDeviations },
  left_side: { joints: [], deviations: ['trunk'] },
  right_side: { joints: [], deviations: ['trunk'] },
} satisfies Record<VisualizationView, { joints: string[]; deviations: string[] }>

describe('Posture visualization visibility', () => {
  it.each(visualizationModes.flatMap(({ value }) => views.map((view) => [value, view] as const)))(
    'selects the display layers for %s with view "%s"',
    (mode, view) => {
      const { skeleton, ...layers } = getVisualizationPolicy(mode, view)
      if (mode === 'general') expect(skeleton).toBeUndefined()
      else if (view === 'left_side' || view === 'right_side') {
        const [ear, shoulder, hip, knee, ankle] = view === 'left_side' ? [7, 11, 23, 25, 27] : [8, 12, 24, 26, 28]
        expect(skeleton).toEqual({
          bilateral: false, markers: [ear, shoulder, hip, knee, ankle],
          connections: [[ear, shoulder], [hip, knee], [knee, ankle]],
        })
      } else {
        expect(skeleton).toEqual({
          bilateral: true, markers: [7, 8, 11, 12, 23, 24, 25, 26, 27, 28],
          connections: [[23, 25], [25, 27], [24, 26], [26, 28]],
        })
      }
      expect(layers).toEqual(
        mode === 'general' ? { joints: allJoints, deviations: allDeviations } : posturePolicies[view],
      )
    },
  )
})
