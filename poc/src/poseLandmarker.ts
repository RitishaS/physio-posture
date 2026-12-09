import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

type Delegate = 'GPU' | 'CPU'

export const poseModels = {
  full: { label: 'Full', asset: 'pose_landmarker_full.task' },
  lite: { label: 'Lite', asset: 'pose_landmarker_lite.task' },
} as const
export type PoseModel = keyof typeof poseModels
export const defaultPoseModel: PoseModel = 'full'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function initializePoseLandmarker(variant: PoseModel, signal: AbortSignal) {
  const model = poseModels[variant]
  const assetPath = `${import.meta.env.BASE_URL}mediapipe`
  const fileset = await FilesetResolver.forVisionTasks(`${assetPath}/wasm`).catch((error: unknown) => {
    throw new Error(`Could not resolve the MediaPipe runtime: ${errorMessage(error)}`)
  })

  let modelAssetBuffer: Uint8Array
  try {
    signal.throwIfAborted()
    const response = await fetch(`${assetPath}/${model.asset}`, { signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    modelAssetBuffer = new Uint8Array(await response.arrayBuffer())
  } catch (error) {
    throw new Error(`Could not load Pose Landmarker ${model.label}: ${errorMessage(error)}`)
  }

  async function create(delegate: Delegate) {
    const landmarker = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetBuffer, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
    })
    return { landmarker, delegate }
  }

  try {
    signal.throwIfAborted()
    return await create('GPU')
  } catch (gpuError) {
    signal.throwIfAborted()
    try {
      return await create('CPU')
    } catch (cpuError) {
      throw new Error(
        `Pose Landmarker ${model.label} could not start. GPU: ${errorMessage(gpuError)}. CPU: ${errorMessage(cpuError)}`,
      )
    }
  }
}

interface ModelRequest {
  variant: PoseModel
  users: number
  controller: AbortController
  ready: Promise<Delegate>
  landmarker?: PoseLandmarker
}

export function createPoseLandmarkerSession() {
  let current: ModelRequest | undefined
  let queue = Promise.resolve()
  let disposalFailure: Error | undefined

  function close(landmarker: PoseLandmarker) {
    try {
      landmarker.close()
    } catch (error) {
      // A failed close leaves ownership uncertain. Require a fresh page before creating another model.
      disposalFailure = new Error(`Could not release the previous Pose Landmarker. Reload the page. ${errorMessage(error)}`)
    }
  }

  function retire(request: ModelRequest) {
    current = undefined
    request.controller.abort()
    const landmarker = request.landmarker
    request.landmarker = undefined
    if (landmarker) close(landmarker)
  }

  function requestModel(variant: PoseModel): ModelRequest {
    if (current?.variant === variant) return current
    if (current) retire(current)

    const controller = new AbortController()
    const request: ModelRequest = {
      variant,
      users: 0,
      controller,
      ready: queue.then(async () => {
        controller.signal.throwIfAborted()
        if (disposalFailure) throw disposalFailure
        const { landmarker, delegate } = await initializePoseLandmarker(variant, controller.signal)
        if (current === request && request.users > 0) {
          request.landmarker = landmarker
        } else {
          if (current === request) retire(request)
          close(landmarker)
        }
        return delegate
      }).catch((error: unknown) => {
        if (current === request) retire(request)
        throw error
      }),
    }

    // A MediaPipe creation already in progress must settle before the next one starts.
    queue = request.ready.then(() => {}, () => {})
    current = request
    return request
  }

  return {
    acquire(variant = defaultPoseModel) {
      const request = requestModel(variant)
      request.users += 1
      let released = false
      return {
        ready: request.ready,
        getLandmarker() {
          return !released && current === request ? request.landmarker : undefined
        },
        release() {
          if (released) return
          released = true
          request.users -= 1
          // Strict Mode runs cleanup and setup again before this microtask.
          queueMicrotask(() => {
            if (current === request && request.users === 0) retire(request)
          })
        },
      }
    },
  }
}
