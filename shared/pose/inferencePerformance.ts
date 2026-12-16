export const inferenceWindowSize = 120

export interface InferencePerformance {
  completedCount: number
  sampleCount: number
  meanMs: number
  medianMs: number
  p95Ms: number
}

export function createInferencePerformance() {
  const durations: number[] = []
  let completedCount = 0
  let nextIndex = 0

  return {
    recordCompleted(durationMs: number) {
      completedCount += 1
      if (!Number.isFinite(durationMs) || durationMs < 0) return
      durations[nextIndex] = durationMs
      nextIndex = (nextIndex + 1) % inferenceWindowSize
    },
    summarize(): InferencePerformance | undefined {
      const sampleCount = durations.length
      if (sampleCount === 0) return undefined

      const sorted = [...durations].sort((a, b) => a - b)
      const meanMs = durations.reduce((mean, duration, index) => mean + (duration - mean) / (index + 1), 0)
      const lowerMiddle = sorted[Math.floor((sampleCount - 1) / 2)]
      const upperMiddle = sorted[Math.floor(sampleCount / 2)]
      return {
        completedCount,
        sampleCount,
        meanMs,
        medianMs: lowerMiddle + (upperMiddle - lowerMiddle) / 2,
        p95Ms: sorted[Math.ceil(0.95 * sampleCount) - 1],
      }
    },
    reset() {
      durations.length = 0
      completedCount = 0
      nextIndex = 0
    },
  }
}
