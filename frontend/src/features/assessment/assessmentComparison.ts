import type { SavedStandingAssessment, StandingObservation } from '../auth/clinicalApi'
import { assessmentNames } from '../self-assessment/selfAssessment'
import { measurements, standing, type Measurement } from './assessmentConfig'
import type { SavedAssessment } from './clinicalWorkspace'
import { executionView, type AssessmentExecution, type AssessmentStepResult } from './executionState'

import { channelLabel } from './standingMeasurementPresentation'
import { standingView } from './standingLive'

export interface MeasurementComparison {
  experimental?: boolean
  ambiguous?: boolean
  previousReason?: string
  currentReason?: string
  key: string
  label: string
  unit: string
  previous?: number
  current?: number
}

export function availableNumber(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function standingObservationKey(observation: Pick<StandingObservation, 'observation_id' | 'side'>) {
  return `${observation.observation_id}:${observation.side}`
}

export function standingObservationLabel(observation: Pick<StandingObservation, 'observation_id' | 'side'>) {
  return observation.side === 'none' ? observation.observation_id : `${observation.observation_id} (${observation.side})`
}

export function standingObservationRules(assessment: SavedStandingAssessment) {
  const prefix = assessment.view.charAt(0).toUpperCase()
  return assessment.protocol_definition.observations.filter(rule => rule.observation_id.startsWith(prefix) &&
    (assessment.view !== 'lateral' || rule.side === 'none' || rule.side === assessment.side))
}

export function compareAssessments(previous: SavedAssessment, current: SavedAssessment): MeasurementComparison[] {
  if (previous.kind === 'full' && current.kind === 'full') return compareFull(previous.data, current.data)
  if (previous.kind === 'standing' && current.kind === 'standing') return compareStanding(previous.data, current.data)
  return []
}

function poseResults(execution: AssessmentExecution) {
  const occurrences = new Map<string, number>()
  const results = new Map(execution.results.map(result => [result.sequence, result]))
  return execution.steps.flatMap(step => {
    const view = executionView(step.assessment_id)
    if (!view) return []
    const poseKey = JSON.stringify([step.assessment_id, step.flexibility_type])
    const occurrence = (occurrences.get(poseKey) ?? 0) + 1
    occurrences.set(poseKey, occurrence)
    return standing.options[view].map(measurement => {
      const value = previewValue(results.get(step.sequence), measurement)
      const key = JSON.stringify([poseKey, occurrence, measurement])
      const pose = assessmentNames.get(step.assessment_id) ?? step.assessment_id
      return [key, { label: `${pose} · Step ${step.sequence} · ${measurements[measurement]}`, value }] as const
    })
  })
}

function previewValue(result: AssessmentStepResult | undefined, measurement: Measurement) {
  return result?.status === 'completed' ? availableNumber(result.preview_angles[measurement]) : undefined
}

function savedChannels(execution: AssessmentExecution) {
  const occurrences = new Map<string, number>()
  const rows = new Map<string, { label: string; value?: number; reason?: string }>()
  for (const result of execution.results) {
    const pose = JSON.stringify([result.assessment_id, result.flexibility_type])
    const occurrence = (occurrences.get(pose) ?? 0) + 1
    occurrences.set(pose, occurrence)
    const s = result.standing_measurements
    if (!s || result.status !== 'completed' || s.execution_id !== execution.id || s.sequence !== result.sequence ||
        s.attempt !== result.attempts || s.view !== standingView(result.assessment_id)) continue
    for (const row of s.measurements) {
      const key = JSON.stringify([pose, occurrence, s.view, s.schema_version, s.definition_version,
        s.capture_policy_version, s.projection, row.observation_id, row.side, row.method, row.proxy, row.unit])
      rows.set(key, {
        label: 'Experimental · ' + s.view + ' #' + occurrence + ' · ' + channelLabel(s.view, row),
        value: row.availability === 'available' ? availableNumber(row.value) : undefined,
        reason: row.unavailable_reason?.replaceAll('-', ' '),
      })
    }
  }
  return rows
}

function compareFull(previous: AssessmentExecution, current: AssessmentExecution): MeasurementComparison[] {
  if (previous.patient_id !== current.patient_id || previous.category !== current.category) return []
  const before = new Map(poseResults(previous))
  const after = new Map(poseResults(current))
  const left = savedChannels(previous)
  const right = savedChannels(current)
  const experimental = [...new Map([...left, ...right])].map(([key, { label }]) => {
    const a = left.get(key)
    const b = right.get(key)
    return {
      key, label, experimental: true, unit: '°', previous: a?.value, current: b?.value,
      previousReason: a ? a.reason : 'Not recorded or incompatible',
      currentReason: b ? b.reason : 'Not recorded or incompatible',
      ambiguous: a?.value !== undefined && b?.value !== undefined && Math.abs(b.value - a.value) >= 180 - 4 * 2 ** -45,
    }
  })
  const previews = [...new Map([...before, ...after])].map(([key, { label }]) => ({
    key, label, unit: '°', previous: before.get(key)?.value, current: after.get(key)?.value,
  }))
  return [...previews, ...experimental]
}

function compareStanding(previous: SavedStandingAssessment, current: SavedStandingAssessment): MeasurementComparison[] {
  if (previous.protocol_version !== current.protocol_version || previous.view !== current.view || previous.side !== current.side) {
    return []
  }
  const before = new Map(previous.observations.map(observation => [standingObservationKey(observation), observation]))
  const after = new Map(current.observations.map(observation => [standingObservationKey(observation), observation]))
  return standingObservationRules(current).flatMap(rule => {
    if (rule.unit === null) return []
    const key = standingObservationKey(rule)
    function value(observation: StandingObservation | undefined) {
      if (observation?.quality !== 'available' || observation.unit !== rule.unit) return
      const { source, method, method_version } = observation.provenance
      if (source !== rule.provenance.source || method !== rule.provenance.method ||
        method_version !== rule.provenance.method_version) return
      return availableNumber(observation.value)
    }
    return [{ key, label: standingObservationLabel(rule), unit: rule.unit, previous: value(before.get(key)), current: value(after.get(key)) }]
  })
}
