import { patientGenders, type PatientInput, type PatientRecord } from '../auth/clinicalApi'
import { emptyFields } from './patientData'
import { validatePatient } from './patientValidation'

export function patientDraft(patient?: PatientRecord) {
  return {
    fullName: patient?.full_name ?? '',
    dateOfBirth: patient?.date_of_birth ?? '',
    gender: patient?.gender ?? '',
    contactNumber: patient?.contact_number ?? '',
    height: patient?.height_cm?.toString() ?? '',
    weight: patient?.weight_kg?.toString() ?? '',
    medicalHistory: patient?.medical_history ?? '',
    healthIssues: patient?.health_issues ?? '',
    painLevel: patient?.pain_level ?? '',
  }
}

export type PatientDraft = ReturnType<typeof patientDraft>

function measurementValue(input: string): number | null {
  const value = input.trim()
  if (!value) return null
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN
}

export function validateClinicalPatient(draft: PatientDraft, today: Date) {
  const { fields, errors: commonErrors } = validatePatient({ ...emptyFields, ...draft }, today)
  const errors: Partial<Record<keyof PatientDraft, string>> = commonErrors
  if (fields.contactNumber.length > 40) errors.contactNumber = 'Use 40 characters or fewer.'
  const height = measurementValue(draft.height)
  const weight = measurementValue(draft.weight)
  if (height !== null && (!Number.isFinite(height) || height <= 0)) errors.height = 'Enter a height greater than 0 cm.'
  if (weight !== null && (!Number.isFinite(weight) || weight <= 0)) errors.weight = 'Enter a weight greater than 0 kg.'
  if (draft.healthIssues.trim().length > 2000) errors.healthIssues = 'Use 2,000 characters or fewer.'
  if (draft.painLevel.trim().length > 200) errors.painLevel = 'Use 200 characters or fewer.'
  const gender = patientGenders.find(value => value === fields.gender) ?? null
  if (fields.gender && gender === null) errors.gender = 'Select a listed gender.'

  const payload: PatientInput = {
    full_name: fields.fullName,
    date_of_birth: fields.dateOfBirth,
    gender,
    contact_number: fields.contactNumber || null,
    height_cm: height,
    weight_kg: weight,
    medical_history: fields.medicalHistory || null,
    health_issues: draft.healthIssues.trim() || null,
    pain_level: draft.painLevel.trim() || null,
  }
  return { payload, errors }
}
