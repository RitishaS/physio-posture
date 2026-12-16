export const views = {
  front: 'Front', back: 'Back', left: 'Left Side', right: 'Right Side',
} as const

export const measurements = {
  shoulder: 'Shoulder alignment', hip: 'Hip alignment', trunk: 'Trunk inclination',
} as const

export const overlays = {
  skeleton: { label: 'Skeleton', color: '#A855F7' },
  reference: { label: 'Reference Lines', color: '#22C55E' },
  deviation: { label: 'Deviation Lines', color: '#EF4444' },
} as const

export type View = keyof typeof views
export type Measurement = keyof typeof measurements
export type Preference = keyof typeof overlays | 'landmarks' | 'mirror'
export type AssessmentConfig = {
  mode: 'standing' | 'sitting'
  title: string
  options: Record<View, readonly Measurement[]>
}

const bilateral = ['shoulder', 'hip', 'trunk'] as const
export const standing: AssessmentConfig = {
  mode: 'standing',
  title: 'Standing Posture Assessment',
  options: { front: bilateral, back: bilateral, left: ['trunk'], right: ['trunk'] },
}

// Sitting candidates are for UI preview only, pending independent clinical review.
export const sitting: AssessmentConfig = {
  mode: 'sitting',
  title: 'Sitting Posture Assessment',
  options: {
    front: ['shoulder', 'hip', 'trunk'],
    back: ['shoulder', 'hip', 'trunk'],
    left: ['trunk'],
    right: ['trunk'],
  },
}
