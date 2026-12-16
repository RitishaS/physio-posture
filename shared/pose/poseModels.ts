export const poseModels = {
  full: { label: 'Full', asset: 'pose_landmarker_full.task' },
  lite: { label: 'Lite', asset: 'pose_landmarker_lite.task' },
} as const

export type PoseModel = keyof typeof poseModels
export const defaultPoseModel: PoseModel = 'full'
