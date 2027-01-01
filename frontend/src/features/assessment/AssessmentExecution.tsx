import { standingRetake } from './standingPersistence'
import StandingSavedMeasurements from './StandingSavedMeasurements'
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { createStandingLive, liveSettings, standingView } from './standingLive'
import StandingMeasurementPanel from './StandingMeasurementPanel'
import CobraMeasurementPanel, { CobraCameraSide } from './CobraMeasurementPanel'
import { createCobraLive } from './cobraLive'
import BridgeMeasurementPanel, { BridgeCameraSide } from './BridgeMeasurementPanel'
import { createBridgeLive } from './bridgeLive'
import { bridgeChannels, type BridgeSide } from '../../../../shared/pose/bridgeMeasurements'
import { standingSelection } from './standingSelection'
import { Link, useNavigate } from 'react-router'
import { assessments, staticPosture, type AssessmentStep, type SelfAssessmentConfig } from '../self-assessment/selfAssessment'
import {
  clinicalApi, ClinicalError, type ClinicalPatient, type StandingCapture,
} from '../auth/clinicalApi'
import { initialState } from './assessmentState'
import { measurements, standing, type View } from './assessmentConfig'
import CameraPreview from './CameraPreview'
import ReferenceMedia from './ReferenceMedia'
import type { CameraState } from './cameraCapture'
import type { PosePreviewStatus } from './livePosePreview'
import { cervicalAvailability, isCervical, elapsedAt, executionProgress, executionView, initialExecutionResults, readPreviewAngles, savedBridgeReadings, savedCobraReadings, unavailableReasons } from './executionState'
import type {
  AssessmentExecution as AssessmentExecutionRecord, AssessmentStepResult, ExecutionStatus, PreviewAngles, PreviousPoseResult,
} from './executionState'
import type { DetectedPose } from '../../../../shared/pose/poseDetection'
import { cobraChannels, type CobraSide } from '../../../../shared/pose/cobraMeasurements'
import { channelKey } from '../../../../shared/pose/standingVisualization'
import './Assessment.css'
import './AssessmentExecution.css'

type Phase = 'positioning' | 'countdown' | 'performing' | 'step-summary' | 'review'

const initialPoseStatus: PosePreviewStatus = { message: 'Camera not started' }
const initialCameraState: CameraState = { status: 'off' }
const retakeUnavailable = 'Retaking saved Standing measurements requires a compatible client and experimental writes enabled for this patient.'
const CAPTURE_RECHECK_MS = 10_000

export default function AssessmentExecution({
  patient, config, csrf,
}: {
  patient: Pick<ClinicalPatient, 'id' | 'full_name'>
  config: SelfAssessmentConfig
  csrf: string
}) {
  const navigate = useNavigate()
  const [execution, setExecution] = useState<AssessmentExecutionRecord | undefined>(undefined)
  const frozenStep = useRef<AssessmentStepResult | undefined>(undefined)
  const experiment = patient.id === import.meta.env.VITE_STANDING_SYNTHETIC_PATIENT_ID
  const executionRef = useRef<AssessmentExecutionRecord | undefined>(undefined)
  const [results, setResults] = useState(() => initialExecutionResults(config.steps))
  const resultsRef = useRef(results)
  const [capture, setCapture] = useState<StandingCapture | undefined>(undefined)
  const captureRef = useRef<StandingCapture | undefined>(undefined)
  const requestIds = useRef<{ capture: string; execution: string } | undefined>(undefined)
  const mounted = useRef(false)
  const writing = useRef(false)
  const [accessLost, setAccessLost] = useState(false)
  const [ending, setEnding] = useState(false)
  const [camera, setCamera] = useState<CameraState>(initialCameraState)
  const [poseStatus, setPoseStatus] = useState<PosePreviewStatus>(initialPoseStatus)
  const [phase, setPhase] = useState<Phase>('positioning')
  const [foreground, setForeground] = useState(() => typeof document === 'undefined' || !document.hidden)
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [paused, setPaused] = useState(false)
  const [countdown, setCountdown] = useState(3)
  const [elapsed, setElapsed] = useState(0)
  const elapsedRef = useRef(0)
  const activeSince = useRef<{ startedAt: number; before: number; deadline: number } | null>(null)
  const detectedSamples = useRef(0)
  const missingSamples = useRef(0)
  const interrupted = useRef(false)
  const landmarkCount = useRef(0)
  const lastAngles = useRef<PreviewAngles>({})
  const liveView = useRef<View | undefined>(undefined)
  const [live] = useState(() => createStandingLive())
  const [selectedAngles, dispatchAngles] = useReducer(standingSelection, [])
  const [cobraLive] = useState(() => createCobraLive())
  const [cobraSide, setCobraSide] = useState<CobraSide>()
  const [cobraAngles, setCobraAngles] = useState<readonly string[]>([])
  const [bridgeLive] = useState(() => createBridgeLive())
  const [bridgeSide, setBridgeSide] = useState<BridgeSide>()
  const [bridgeAngles, setBridgeAngles] = useState<readonly string[]>([])
  const [showLandmarks, setShowLandmarks] = useState<boolean>()
  const completionStarted = useRef(false)
  const [completionSaveFailed, setCompletionSaveFailed] = useState(false)
  const [previous, setPrevious] = useState<{ id: string; value: PreviousPoseResult | null }>()
  const reviewHeading = useRef<HTMLHeadingElement>(null)

  const steps = execution?.steps ?? config.steps
  const currentStep = steps[index]
  const nextStep = steps.find((_, position) => position !== index && results[position]?.status === 'pending')
  const currentResult = results[index]
  const name = currentStep ? assessmentName(currentStep) : ''
  const assessmentId = currentStep?.assessment_id
  const pose = assessmentId ? assessments.get(assessmentId) : undefined
  const view = assessmentId ? executionView(assessmentId) : undefined
  const cervical = isCervical(assessmentId ?? '')
  const cobra = assessmentId === 'cobra'
  const bridge = assessmentId === 'bridge'
  liveView.current = view
  const previousResult = previous?.id === assessmentId ? previous?.value : undefined
  const progress = executionProgress(results)
  const cameraLive = camera.status === 'live'
  const personDetected = poseStatus.diagnostics?.personDetected === true
  const measurementView = standingView(assessmentId)
  const measuring = cameraLive && foreground && !accessLost && !ending && !busy && !completionSaveFailed &&
    (phase === 'positioning' || phase === 'countdown' || (phase === 'performing' && !paused))
  const activeView = measuring ? measurementView : undefined
  const activeCobraSide = measuring && cobra && capture ? cobraSide : undefined
  const activeBridgeSide = measuring && bridge && capture ? bridgeSide : undefined

  // Even adjacent steps with the same view and every new hold need fresh samples.
  useLayoutEffect(() => {
    live.select(activeView)
    if (!activeView) return
    const timer = window.setInterval(live.refresh, liveSettings.refreshMs)
    return () => {
      window.clearInterval(timer)
      live.select()
    }
  }, [live, activeView, index, phase, currentResult?.attempts, camera, capture?.id, execution?.id])
  // Temporary interruptions invalidate frames, not the clinician's choices.
  const finished = phase === 'step-summary' || phase === 'review' || ending || accessLost
  useLayoutEffect(() => {
    dispatchAngles({ type: 'clear' })
  }, [camera, measurementView, index, currentResult?.attempts, capture?.id, execution?.id, finished])
  // Pause and tracking loss end a live window. Only a change of hold identity
  // or leaving the assessment discards the qualified result.
  useLayoutEffect(() => {
    if (!cobra || finished) return
    return cobraLive.resetHold
  }, [cobraLive, cobra, finished, execution?.id, capture?.id, index, currentStep?.sequence,
    currentResult?.attempts, cobraSide])
  useLayoutEffect(() => {
    if (!activeCobraSide) return
    cobraLive.select(activeCobraSide)
    const timer = window.setInterval(cobraLive.refresh, liveSettings.refreshMs)
    return () => {
      window.clearInterval(timer)
      cobraLive.select()
    }
  }, [cobraLive, activeCobraSide, index, currentResult?.attempts, camera, capture?.id, execution?.id])
  useLayoutEffect(() => {
    setCobraSide(undefined)
    setCobraAngles([])
  }, [index])

  function chooseCobraSide(side: CobraSide) {
    setCobraSide(side)
    setCobraAngles(cobraChannels(side).map(({ key }) => channelKey(key)))
  }
  useLayoutEffect(() => {
    if (!bridge || finished) return
    return bridgeLive.resetHold
  }, [bridgeLive, bridge, finished, execution?.id, capture?.id, index, currentStep?.sequence,
    currentResult?.attempts, bridgeSide])
  useLayoutEffect(() => {
    if (!activeBridgeSide) return
    bridgeLive.select(activeBridgeSide)
    const timer = window.setInterval(bridgeLive.refresh, liveSettings.refreshMs)
    return () => {
      window.clearInterval(timer)
      bridgeLive.select()
    }
  }, [bridgeLive, activeBridgeSide, index, currentResult?.attempts, camera, capture?.id, execution?.id])
  useLayoutEffect(() => {
    setBridgeSide(undefined)
    setBridgeAngles([])
  }, [index])

  function chooseBridgeSide(side: BridgeSide) {
    setBridgeSide(side)
    setBridgeAngles(bridgeChannels(side).map(({ key }) => channelKey(key)))
  }
  const landmarksVisible = showLandmarks ?? (cobra || bridge)
  const previewPreferences = useMemo(() => ({ ...initialState.preferences, landmarks: landmarksVisible }),
    [landmarksVisible])
  const ready = cameraLive && personDetected && foreground && !accessLost && !ending && (!bridge || !!bridgeSide)
  const reviewing = phase === 'review'

  const closeCapture = useCallback(() => {
    const current = captureRef.current
    captureRef.current = undefined
    setCapture(undefined)
    if (current) void clinicalApi.closeCapture(current.id, csrf).catch(() => undefined)
  }, [csrf])

  const endCameraAccess = useCallback(() => {
    if (executionRef.current) {
      setAccessLost(true)
      setMessage('Camera access ended. End the session to review the saved results.')
    } else {
      requestIds.current = undefined
    }
    closeCapture()
  }, [closeCapture])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (captureRef.current) {
        void clinicalApi.closeCapture(captureRef.current.id, csrf).catch(() => undefined)
      }
    }
  }, [csrf])

  useEffect(() => {
    const visibility = () => {
      live.invalidate()
      cobraLive.invalidate()
      bridgeLive.invalidate()
      setForeground(!document.hidden)
    }
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [live, cobraLive, bridgeLive])

  useEffect(() => {
    if (!assessmentId || reviewing) return
    const request = new AbortController()
    void clinicalApi.previousPoseResult(patient.id, assessmentId, staticPosture.category, request.signal)
      .then(value => { if (!request.signal.aborted) setPrevious({ id: assessmentId, value }) })
      .catch(() => { if (!request.signal.aborted) setPrevious(undefined) })
    return () => request.abort()
  }, [patient.id, assessmentId, reviewing])

  useEffect(() => {
    if (!capture || reviewing || accessLost || ending) return
    const request = new AbortController()
    let timer: number
    async function recheck(id: string) {
      try {
        await clinicalApi.capture(id, request.signal)
        if (!request.signal.aborted) timer = window.setTimeout(() => void recheck(id), CAPTURE_RECHECK_MS)
      } catch {
        if (!request.signal.aborted) {
          endCameraAccess()
        }
      }
    }
    timer = window.setTimeout(() => void recheck(capture.id), CAPTURE_RECHECK_MS)
    return () => { request.abort(); window.clearTimeout(timer) }
  }, [capture, reviewing, accessLost, ending, endCameraAccess])

  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus()
  }, [reviewing])

  const handleCameraState = useCallback((state: CameraState) => {
    setCamera(state)
    if (state.status !== 'live') {
      setPoseStatus(initialPoseStatus)
    }
  }, [])
  const accountFrame = useCallback((pose: DetectedPose | undefined, width: number, height: number) => {
    lastAngles.current = readPreviewAngles(liveView.current, pose, width, height)
    if (pose?.landmarks.length) {
      detectedSamples.current += 1
      landmarkCount.current = Math.max(landmarkCount.current, pose.landmarks.length)
    } else {
      missingSamples.current += 1
    }
  }, [])

  const handleFrame = useCallback((pose: DetectedPose | undefined, width: number, height: number) => {
    // Experimental Standing holds account directly inside the eligible inference callback.
    if (experiment && liveView.current) return
    if (!activeSince.current || completionStarted.current || writing.current) return
    if (performance.now() <= activeSince.current.deadline) accountFrame(pose, width, height)
  }, [experiment, accountFrame])

  const save = useCallback(async (
    nextResults: AssessmentStepResult[], status: ExecutionStatus, finalized = false,
  ) => {
    const current = executionRef.current
    if (!current) throw new Error('Assessment session is not ready to save.')
    const saved = await clinicalApi.saveAssessmentExecution(
      current.id, current.revision, status, nextResults, csrf, finalized,
    )
    executionRef.current = saved
    resultsRef.current = saved.results
    setExecution(saved)
    setResults(saved.results)
    return saved
  }, [csrf])

  const finishStep = useCallback(async (elapsedSeconds: number) => {
    if (completionStarted.current || writing.current || !currentStep) return
    completionStarted.current = true
    writing.current = true
    setCompletionSaveFailed(false)
    setBusy(true)
    setMessage('')
    const hasMissingDetection = interrupted.current || missingSamples.current > 0 || detectedSamples.current === 0
    const next = [...resultsRef.current]
    const snapshot = experiment && measurementView && !frozenStep.current ? live.freeze() : undefined
    const cobraSnapshot = cobra && !frozenStep.current ? cobraLive.freeze() : undefined
    const bridgeSnapshot = bridge && !frozenStep.current ? bridgeLive.freeze() : undefined
    frozenStep.current ??= {
      ...next[index],
      ...(snapshot ? { standing_measurements: snapshot } : {}),
      ...(cobraSnapshot && detectedSamples.current ? { cobra_measurements: cobraSnapshot } : {}),
      ...(bridgeSnapshot && detectedSamples.current ? { bridge_measurements: bridgeSnapshot } : {}),
      status: 'completed',
      elapsed_seconds: Math.min(currentStep.duration_seconds, Math.floor(elapsedSeconds)),
      detected_samples: detectedSamples.current,
      missing_samples: missingSamples.current,
      landmark_count: landmarkCount.current,
      quality_status: 'unverified',
      result_valid: false,
      unavailable_reason: hasMissingDetection ? 'no-person-detected' : 'protocol-unapproved',
      preview_angles: executionView(currentStep.assessment_id) ? lastAngles.current : {},
    }
    next[index] = frozenStep.current
    const final = next.every(result => result.status !== 'pending')
    try {
      await save(next, final ? 'completed' : 'in_progress')
      frozenStep.current = undefined
      live.cancelHold()
      setPhase('step-summary')
      elapsedRef.current = 0
      activeSince.current = null
      setElapsed(0)
    } catch (error) {
      completionStarted.current = false
      setCompletionSaveFailed(true)
      setMessage(error instanceof ClinicalError && error.status === 409
        ? 'This assessment changed in another session. Reload the page before continuing.'
        : 'The assessment result could not be saved. Retry before advancing.')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }, [currentStep, index, save, experiment, measurementView, live, cobra, cobraLive, bridge, bridgeLive])

  const finishStepRef = useRef(finishStep)
  finishStepRef.current = finishStep

  useEffect(() => {
    if (phase !== 'countdown') return
    if (!ready) {
      setPhase('positioning')
      return
    }
    const deadline = performance.now() + 3000
    const timer = window.setInterval(() => {
      if (writing.current) return
      const remaining = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
      setCountdown(remaining)
      if (remaining === 0) {
        window.clearInterval(timer)
        elapsedRef.current = 0
        activeSince.current = null
        detectedSamples.current = 0
        missingSamples.current = 0
        interrupted.current = false
        landmarkCount.current = 0
        lastAngles.current = {}
        frozenStep.current = undefined
        completionStarted.current = false
        setElapsed(0)
        setPaused(false)
        setPhase('performing')
      }
    }, 100)
    return () => window.clearInterval(timer)
  }, [phase, ready])

  function freezeHold() {
    const active = activeSince.current
    if (active && currentStep) {
      if (cobra) cobraLive.freeze()
      if (bridge) bridgeLive.freeze()
      elapsedRef.current = elapsedAt(active.before, active.startedAt, performance.now(), currentStep.duration_seconds)
      activeSince.current = null
      setElapsed(elapsedRef.current)
    }
    setPaused(true)
  }

  useEffect(() => {
    if (phase !== 'performing' || paused || !currentStep) return
    if (!ready) {
      // A post-deadline loss may reach React before the delayed completion timer.
      if ((cobra || bridge) && elapsedRef.current >= currentStep.duration_seconds) {
        void finishStepRef.current(currentStep.duration_seconds)
        return
      }
      if (experiment && measurementView && !frozenStep.current && live.freeze()) {
        void finishStepRef.current(currentStep.duration_seconds)
        return
      }
      live.cancelHold()
      if (cobra) cobraLive.freeze()
      if (bridge) bridgeLive.freeze()
      interrupted.current = true
      lastAngles.current = {}
      setPaused(true)
      return
    }
    const startedAt = performance.now()
    const deadline = startedAt + (currentStep.duration_seconds - elapsedRef.current) * 1000
    const active = { startedAt, before: elapsedRef.current, deadline }
    activeSince.current = active
    if (cobra) cobraLive.startHold(deadline)
    if (bridge) bridgeLive.startHold(deadline)
    if (experiment && measurementView && executionRef.current) {
      live.startHold(active.startedAt, deadline, executionRef.current.id, currentStep.sequence, resultsRef.current[index].attempts, accountFrame)
    }
    const timer = window.setInterval(() => {
      if (activeSince.current !== active) return
      const currentElapsed = elapsedAt(active.before, active.startedAt, performance.now(), currentStep.duration_seconds)
      setElapsed(currentElapsed)
      if (performance.now() >= deadline && !writing.current) {
        window.clearInterval(timer)
        elapsedRef.current = currentStep.duration_seconds
        activeSince.current = null
        void finishStepRef.current(currentStep.duration_seconds)
      }
    }, 100)
    return () => {
      window.clearInterval(timer)
      if (activeSince.current === active) {
        elapsedRef.current = elapsedAt(active.before, active.startedAt, performance.now(), currentStep.duration_seconds)
        setElapsed(elapsedRef.current)
        activeSince.current = null
      }
    }
  }, [currentStep, paused, phase, ready, experiment, live, measurementView, index, accountFrame,
    cobra, cobraLive, cobraSide, bridge, bridgeLive, bridgeSide])

  useEffect(() => {
    if (phase !== 'step-summary' || busy) return
    const timer = window.setTimeout(() => {
      const next = resultsRef.current.findIndex(result => result.status === 'pending')
      if (next === -1) {
        setCamera(initialCameraState)
        setPoseStatus(initialPoseStatus)
        setPhase('review')
      } else {
        elapsedRef.current = 0
        setElapsed(0)
        detectedSamples.current = 0
        missingSamples.current = 0
        landmarkCount.current = 0
        setIndex(next)
        setPhase('positioning')
      }
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [busy, phase, index])

  async function beginSession(signal?: AbortSignal) {
    if (executionRef.current) return executionRef.current
    requestIds.current ??= { capture: window.crypto.randomUUID(), execution: window.crypto.randomUUID() }
    const ids = requestIds.current
    const opened = captureRef.current ?? await clinicalApi.openAssessmentCapture(ids.capture, patient.id, csrf)
    if (!mounted.current || signal?.aborted) {
      await clinicalApi.closeCapture(opened.id, csrf)
      throw new Error('Assessment start interrupted.')
    }
    captureRef.current = opened
    setCapture(opened)
    const started = await clinicalApi.startAssessmentExecution(ids.execution, patient.id, opened.id, staticPosture.category, csrf)
    if (!mounted.current || signal?.aborted) throw new Error('Assessment start interrupted.')
    executionRef.current = started
    resultsRef.current = started.results
    setExecution(started)
    setResults(started.results)
    return started
  }

  async function authorizeCamera(signal: AbortSignal) {
    if (writing.current || accessLost) return false
    writing.current = true
    setBusy(true)
    setMessage('')
    try {
      await beginSession(signal)
      if (captureRef.current) await clinicalApi.capture(captureRef.current.id, signal)
      return !signal.aborted
    } catch (error) {
      if (!signal.aborted) {
        if (error instanceof ClinicalError && [401, 403, 404].includes(error.status)) {
          endCameraAccess()
          if (!executionRef.current) setMessage(error.status === 401
            ? 'Your session expired. Sign in again to start the assessment.' : 'Camera access could not be confirmed for this patient.')
        } else {
          setMessage('Camera authorization could not be confirmed. Retry or stop this assessment.')
        }
      }
      return false
    } finally {
      writing.current = false
      if (mounted.current) setBusy(false)
    }
  }

  async function skipCurrent() {
    if (writing.current || !currentStep || accessLost) return
    writing.current = true
    completionStarted.current = true
    if (phase === 'performing') freezeHold()
    else if (phase === 'countdown') setPhase('positioning')
    setBusy(true)
    try {
      const started = await beginSession()
      const savedStep = started.steps[index]
      if (savedStep.assessment_id !== currentStep.assessment_id || savedStep.duration_seconds !== currentStep.duration_seconds) {
        setMessage('The saved sequence changed. Check the current assessment before skipping it.')
        return
      }
      const next = [...resultsRef.current]
      next[index] = {
        ...next[index], status: 'skipped', elapsed_seconds: Math.floor(elapsedRef.current),
        detected_samples: detectedSamples.current, missing_samples: missingSamples.current,
        landmark_count: landmarkCount.current, unavailable_reason: 'skipped',
      }
      const final = next.every(result => result.status !== 'pending')
      await save(next, final ? 'completed' : 'in_progress')
      setMessage('')
      live.cancelHold()
      frozenStep.current = undefined
      setCompletionSaveFailed(false)
      setPhase('step-summary')
      activeSince.current = null
    } catch (error) {
      completionStarted.current = false
      setMessage(error instanceof ClinicalError && error.status === 409
        ? 'This assessment changed in another session. Reload before continuing.'
        : 'The skipped assessment could not be saved.')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  async function stopSession() {
    if (writing.current || !currentStep) return
    const current = executionRef.current
    if (!current) {
      closeCapture()
      navigate('/patients/' + patient.id)
      return
    }
    writing.current = true
    completionStarted.current = true
    if (phase === 'performing') freezeHold()
    setEnding(true)
    setBusy(true)
    try {
      const next = [...current.results]
      if (phase === 'performing' && !accessLost) {
        next[index] = {
          ...next[index], elapsed_seconds: Math.floor(elapsedRef.current),
          detected_samples: detectedSamples.current, missing_samples: missingSamples.current, landmark_count: landmarkCount.current,
        }
      }
      try {
        await save(next, 'stopped')
      } catch (error) {
        if (!(error instanceof ClinicalError) || ![403, 404].includes(error.status)) throw error
        await save(current.results, 'stopped')
      }
      setCamera(initialCameraState)
      setPoseStatus(initialPoseStatus)
      setMessage('')
      setPhase('review')
      closeCapture()
      activeSince.current = null
    } catch {
      completionStarted.current = false
      setMessage('The session could not be stopped and saved. Retry stopping before leaving this page.')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  async function retakeStep(position: number) {
    if (writing.current || !resultsRef.current[position] || !executionRef.current || accessLost) return
    const snapshot = resultsRef.current[position].standing_measurements
    const acknowledgement = standingRetake(snapshot, experiment)
    if (!acknowledgement) {
      setMessage(retakeUnavailable)
      return
    }
    writing.current = true
    if (phase === 'performing') freezeHold()
    const next = [...resultsRef.current]
    next[position] = {
      ...next[position],
      ...acknowledgement,
      status: 'pending',
      elapsed_seconds: 0,
      detected_samples: 0,
      missing_samples: 0,
      landmark_count: 0,
      preview_angles: {},
      unavailable_reason: 'not-assessed',
      standing_measurements: undefined,
      cobra_measurements: undefined,
      ...(next[position].assessment_id === 'bridge' ? { bridge_measurements: undefined } : {}),
      attempts: next[position].attempts + 1,
    }
    setBusy(true)
    try {
      await save(next, 'in_progress')
      frozenStep.current = undefined
      live.cancelHold()
      detectedSamples.current = 0
      missingSamples.current = 0
      landmarkCount.current = 0
      elapsedRef.current = 0
      setElapsed(0)
      setMessage('')
      setCompletionSaveFailed(false)
      setIndex(position)
      setPhase('positioning')
    } catch (error) {
      setMessage(snapshot && error instanceof ClinicalError && error.status === 403
        ? retakeUnavailable + ' Check capture access and server settings.'
        : 'The retake could not be prepared. Retry before continuing.')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  function togglePause() {
    if (!paused) {
      if (activeSince.current && performance.now() >= activeSince.current.deadline && currentStep) {
        void finishStepRef.current(currentStep.duration_seconds)
        return
      }
      live.cancelHold()
      freezeHold()
    } else if (ready) {
      setPaused(false)
    }
  }

  async function saveReview(finalized: boolean) {
    const current = executionRef.current
    if (writing.current || !current || current.status === 'in_progress') return
    writing.current = true
    setBusy(true)
    setMessage('')
    try {
      await save(resultsRef.current, current.status, finalized)
      if (finalized) {
        if (captureRef.current) await clinicalApi.closeCapture(captureRef.current.id, csrf).catch(() => undefined)
        captureRef.current = undefined
        navigate('/patients/' + patient.id)
      }
    } catch (error) {
      setMessage(error instanceof ClinicalError && error.status === 409
        ? 'The review changed in another session or has already been finalized. Reload before editing.'
        : 'The review could not be saved. Your edits are still on this page.')
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  function editObservation(stepIndex: number, observation: string) {
    const next = resultsRef.current.map((result, position) =>
      position === stepIndex ? { ...result, observation } : result)
    resultsRef.current = next
    setResults(next)
  }

  return <div className="assessment execution-page">
    <header className="assessment-heading">
      <Link className="back" to={'/patients/' + patient.id}>← Back to patient profile</Link>
      <h1>Pose Execution Session</h1>
      <p>{patient.full_name} · {staticPosture.name}</p>
    </header>

    {message && <p role="alert">{message}</p>}

    {!currentStep && <section className="execution-card">
      <h2>Assessment sequence</h2>
      <p>Save at least one assessment in the patient’s self-assessment list to start a session.</p>
      <Link to={'/patients/' + patient.id + '/self-assessment'}>Edit Self-Assessment</Link>
    </section>}

    {!reviewing && currentStep && <div className="execution-workspace">
      <div className="execution-primary">
        <section className="execution-card execution-camera" aria-label="Live assessment">
          <div className="execution-progress-heading">
            <h2>Live camera</h2>
            <span aria-live="polite">Pose {index + 1} of {steps.length} · {progress.completed + progress.skipped} finished</span>
          </div>
          <progress className="execution-session-progress" aria-label="Session progress"
            value={progress.completed + progress.skipped} max={steps.length} />
          {cobra && !accessLost && !ending && <CobraCameraSide side={cobraSide}
            onChange={chooseCobraSide} disabled={finished || busy} />}
          {bridge && !accessLost && !ending && <BridgeCameraSide side={bridgeSide}
            onChange={chooseBridgeSide} disabled={phase !== 'positioning' || busy} />}
          {!accessLost && !ending ? <CameraPreview mode={bridge ? 'bridge' : cobra ? 'cobra' : cervical ? 'landmarks' : view ? 'standing' : 'general'}
            view={(bridge ? bridgeSide : cobra ? cobraSide : view) ?? 'front'}
            preferences={previewPreferences} enabled lockModel={phase !== 'positioning'}
            authorizeStart={authorizeCamera} onCameraState={handleCameraState} onPoseStatus={setPoseStatus}
            standingLive={live} cobraLive={cobraLive} bridgeLive={bridgeLive} onFrame={handleFrame} staticAngleLabels
            selectedAngles={bridge ? bridgeAngles : cobra ? cobraAngles : selectedAngles}
            viewLabel={bridge ? (bridgeSide ? undefined : 'Lateral camera view')
              : view || (cobra && cobraSide) ? undefined : cobra ? 'Lateral camera view' : 'Live posture preview'}
            help="Video and raw landmarks stay in this browser." /> :
            <div className="camera-surface"><h2>Camera stopped</h2></div>}

          {cameraLive && !accessLost && !ending && <div className="execution-live-readout">
            <div className="execution-progress-heading">
              <h3>{bridge ? 'Live Bridge measurements' : cobra ? 'Live Cobra measurements' : measurementView ? 'Live Standing measurements' : 'Live preview measurements'}</h3>
              <label className="execution-landmarks">
                <input type="checkbox" checked={landmarksVisible} onChange={event => setShowLandmarks(event.target.checked)} />
                Show landmarks
              </label>
            </div>
            {bridge ? <BridgeMeasurementPanel live={bridgeLive} side={bridgeSide}
              selected={bridgeAngles} onSelect={setBridgeAngles} disabled={finished || busy} />
              : cobra ? <CobraMeasurementPanel live={cobraLive} side={cobraSide}
              selected={cobraAngles} onSelect={setCobraAngles} disabled={finished || busy} />
              : measurementView ? <StandingMeasurementPanel live={live} view={measurementView}
              selected={selectedAngles} dispatch={dispatchAngles} disabled={finished || busy} />
              : <PreviewMeasurements assessmentId={currentStep.assessment_id} />}
          </div>}

          {phase === 'positioning' && <>
            <p className="execution-position-status" role="status">
              {ending || accessLost ? 'Camera stopped.' : !cameraLive ?
                'Start the camera and position the patient in view.' :
                bridge && !bridgeSide ? 'Select the camera-facing side to start the Bridge assessment.' :
                ready ? 'Person detected. Check the patient’s position before starting the timed hold.' :
                  'Patient visibility is poor. Check framing, lighting, and camera position.'}
            </p>
            <div className="assessment-buttons">
              <button className="execution-primary-button" type="button" disabled={busy || ending || !ready}
                onClick={() => { setCountdown(3); setPhase('countdown') }}>Start 3-second countdown</button>
            </div>
          </>}

          {phase === 'countdown' && <div className="execution-countdown" role="status" aria-live="assertive">
            Starting in <strong>{countdown}</strong>
          </div>}

          {phase === 'performing' && <>
            {!ready && <p role="alert">Hold paused. Bring the patient back into view before resuming.</p>}
            <div className="execution-performance">
              <div className="execution-timer" aria-live="off">
                {formatSeconds(Math.max(0, currentStep.duration_seconds - elapsed))}
              </div>
              <p>{paused ? 'Hold paused' : 'Time remaining'}</p>
              <progress aria-label="Timed hold progress" value={elapsed} max={currentStep.duration_seconds} />
            </div>
            {completionSaveFailed && <div className="assessment-buttons">
              <button type="button" disabled={busy} onClick={() => void finishStepRef.current(elapsedRef.current)}>
                Retry saving result
              </button>
            </div>}
            <div className="assessment-buttons">
              <button className="execution-primary-button" type="button"
                disabled={busy || ending || completionSaveFailed || (paused && !ready)} onClick={togglePause}>
                {paused ? 'Resume' : 'Pause'}
              </button>
              <button type="button" disabled={busy || ending || accessLost} onClick={() => void retakeStep(index)}>Retake this assessment</button>
            </div>
          </>}

          {phase === 'step-summary' && <div className="execution-step-summary" role="status">
            <h3>{currentResult?.status === 'skipped' ? 'Assessment skipped' : 'Timed hold complete'}</h3>
            <p>Result unavailable · {unavailableReasons[currentResult.unavailable_reason]}</p>
            <p>Detection quality: unverified · Observed detection samples: {currentResult?.detected_samples ?? 0}
              detected, {currentResult?.missing_samples ?? 0} missing.</p>
            <div className="assessment-buttons">
              {standingRetake(currentResult.standing_measurements, experiment)
                ? <button type="button" disabled={busy || accessLost} onClick={() => void retakeStep(index)}>Retake this assessment</button>
                : <span>{retakeUnavailable}</span>}
              <span>{nextStep ? 'Moving to the next assessment…' : 'Opening review…'}</span>
            </div>
          </div>}

          <div className="assessment-buttons execution-controls">
            {phase !== 'step-summary' && <button type="button" disabled={busy || ending || accessLost}
              onClick={() => void skipCurrent()}>Skip this assessment</button>}
            {execution?.status !== 'completed' && <button className="execution-end-button" type="button"
              disabled={busy}
              onClick={() => void stopSession()}>End Session</button>}
          </div>
        </section>
        <section className="execution-card execution-progress" aria-labelledby="execution-sequence-heading">
          <h2 id="execution-sequence-heading">Pose sequence</h2>
          <ol className="execution-step-list">
            {steps.map((step, position) => <li key={step.sequence} aria-current={position === index ? 'step' : undefined}>
              <span>{assessmentName(step)} · {step.duration_seconds} sec</span>
              <small>{results[position]?.status === 'completed' ? 'Completed · result unverified' :
                results[position]?.status === 'skipped' ? 'Skipped' : position === index ? 'Current' : 'Remaining'}</small>
            </li>)}
          </ol>
        </section>
      </div>

      <aside className="execution-card execution-reference" tabIndex={0} aria-labelledby="current-assessment-heading">
        <div className="execution-pose-heading">
          <p>Current pose</p>
          <h2 id="current-assessment-heading">{name}</h2>
          <p><strong>{currentStep.duration_seconds} sec</strong> hold</p>
        </div>
        <ReferenceMedia key={currentStep.sequence + ':' + currentResult.attempts} poseName={name}
          reference={pose?.approvedReference} />
        <section className="execution-instructions">
          <h3>Instructions</h3>
          <p>{pose?.instructions ?? pose?.approvedReference?.instructions ?? 'Pose instructions have not been added.'}</p>
          {currentStep.flexibility_type && <p>Focus area · {flexibilityLabel(currentStep.flexibility_type)}</p>}
        </section>
        <section className="execution-next-pose" aria-label="Next pose">
          <h3>Next pose</h3>
          {nextStep ? <p><strong>{assessmentName(nextStep)}</strong> · {nextStep.duration_seconds} sec</p> :
            <p>Assessment review follows this pose.</p>}
        </section>
        {previousResult && <section aria-label="Previous result">
          <h3>Previous result</h3>
          <p>{new Date(previousResult.recorded_at).toLocaleDateString()} · {previousResult.result.elapsed_seconds} sec</p>
          <p>Detection unverified · {unavailableReasons[previousResult.result.unavailable_reason]}</p>
          <PreviewMeasurements assessmentId={currentStep.assessment_id} angles={previousResult.result.preview_angles}
            cobraMeasurements={previousResult.result.cobra_measurements} bridgeMeasurements={previousResult.result.bridge_measurements} />
          <StandingSavedMeasurements result={previousResult.result} />
        </section>}
      </aside>
    </div>}

    {execution && phase === 'review' && <section className="execution-card" aria-labelledby="execution-review-heading">
      <h2 id="execution-review-heading" tabIndex={-1} ref={reviewHeading}>Assessment Review</h2>
      <p>{patient.full_name} · {steps.length} configured assessments · Session {execution.status}</p>
      <p className="execution-warning">Approval records the clinician’s review. Detection and measurement availability remain as shown.</p>
      <div className="execution-review-list">
        {steps.map((step, position) => {
          const result = results[position]
          return <article className="execution-review-step" key={`${step.sequence}:${step.assessment_id}`}>
            <header><h3>{step.sequence}. {assessmentName(step)}</h3>
              <span>{step.duration_seconds} sec · {result.status === 'pending' ? 'Incomplete' : result.status}</span></header>
            <dl>
              <div><dt>Result</dt><dd>Unavailable · {unavailableReasons[result.unavailable_reason]}</dd></div>
              <div><dt>Detection quality</dt><dd>{result.quality_status}; {result.detected_samples} detected samples,
                {` ${result.missing_samples} missing; ${result.landmark_count} `}maximum landmarks</dd></div>
              <div><dt>Elapsed</dt><dd>{result.elapsed_seconds} sec of {step.duration_seconds} sec</dd></div>
              <div><dt>{step.assessment_id === 'bridge' ? 'Unvalidated 2D measurements' : 'Preview measurements'}</dt><dd>
                <PreviewMeasurements assessmentId={step.assessment_id} angles={result.preview_angles}
                  cobraMeasurements={result.cobra_measurements} bridgeMeasurements={result.bridge_measurements} />
              </dd></div>
              <div><dt>Clinical posture classification</dt><dd>Unavailable</dd></div>
            </dl>
            <StandingSavedMeasurements result={result} />
            <label>Physiotherapist observation
              <textarea rows={3} maxLength={2000} value={result.observation}
                disabled={execution.finalized || busy}
                onChange={event => editObservation(position, event.target.value)} />
            </label>
            {execution.status === 'completed' && !execution.finalized && !accessLost && <div className="assessment-buttons">
              {standingRetake(result.standing_measurements, experiment)
                ? <button type="button" disabled={busy} onClick={() => void retakeStep(position)}>Retake {assessmentName(step)}</button>
                : <span>{retakeUnavailable}</span>}
            </div>}
          </article>
        })}
      </div>
      <p className="execution-review-counts">
        {progress.completed} timed holds · {progress.skipped} skipped · {progress.remaining} incomplete
      </p>
      <div className="assessment-buttons">
        <button type="button" disabled={busy || execution.finalized} onClick={() => void saveReview(false)}>
          {busy ? 'Saving…' : 'Save review'}
        </button>
        <button type="button" disabled={busy || execution.finalized} onClick={() => void saveReview(true)}>
          Approve and finalize
        </button>
        {execution.finalized && <Link to={'/patients/' + patient.id}>Return to patient profile</Link>}
      </div>
      {execution.finalized && <p role="status">Review finalized by the signed-in clinician.</p>}
    </section>}
  </div>
}

function assessmentName(step: AssessmentStep) {
  return assessments.get(step.assessment_id)?.name ?? step.assessment_id
}

function PreviewMeasurements({ assessmentId, angles = {}, cobraMeasurements, bridgeMeasurements }: {
  assessmentId: string; angles?: PreviewAngles
  cobraMeasurements?: AssessmentStepResult["cobra_measurements"]
  bridgeMeasurements?: AssessmentStepResult["bridge_measurements"]
}) {
  const view = executionView(assessmentId)
  if (isCervical(assessmentId)) return <span>Cervical ROM: {cervicalAvailability}</span>
  if (assessmentId === 'bridge') {
    return <ul className="execution-measurements">{savedBridgeReadings(bridgeMeasurements).map(row =>
      <li key={row.label}>{row.label} · {row.value}{row.details && ' · ' + row.details}</li>
    )}</ul>
  }
  if (assessmentId === 'cobra') {
    return <ul className="execution-measurements">{savedCobraReadings(cobraMeasurements).map(row =>
      <li key={row.label}>{row.label} · {row.value}{row.details && ' · ' + row.details}</li>
    )}</ul>
  }
  if (!view) return <span>Unavailable for this pose</span>
  return <ul className="execution-measurements"
    aria-label="Unverified image-plane angles from the final hold frame">
    {standing.options[view].map(key => <li key={key}>{measurements[key]} ·{' '}
      {angles[key] === undefined ? 'Unavailable' : `${angles[key].toFixed(1)}° (unverified)`}
    </li>)}
  </ul>
}

function flexibilityLabel(id: string) {
  return staticPosture.flexibilityTypes.find(option => option.id === id)?.name ?? id
}

function formatSeconds(seconds: number) {
  const rounded = Math.ceil(seconds)
  const minutes = Math.floor(rounded / 60)
  return `${String(minutes).padStart(2, '0')}:${String(rounded % 60).padStart(2, '0')}`
}
