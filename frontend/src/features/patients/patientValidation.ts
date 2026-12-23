import { ageAt, emptyFields, type PatientFields } from './patientData'

type FieldErrors = Partial<Record<keyof PatientFields, string>>

export const contactHelp = 'Use 7–15 digits. A leading +, spaces, parentheses and hyphens are allowed.'

export function validatePatient(draft: PatientFields, today: Date) {
  const fields = { ...emptyFields }
  for (const key of Object.keys(fields) as (keyof PatientFields)[]) fields[key] = draft[key].trim()
  const errors: FieldErrors = {}
  if (!fields.fullName) errors.fullName = 'Enter the patient’s full name.'
  else if (fields.fullName.length > 120) errors.fullName = 'Use 120 characters or fewer.'
  if (!fields.dateOfBirth) errors.dateOfBirth = 'Select a date of birth.'
  else if (ageAt(fields.dateOfBirth, today) === undefined) errors.dateOfBirth = 'Enter a valid date today or earlier.'
  if (fields.contactNumber && (!/^\+?[0-9 ()-]+$/.test(fields.contactNumber) ||
    !/^\d{7,15}$/.test(fields.contactNumber.replace(/\D/g, '')))) {
    errors.contactNumber = 'Enter a valid contact number.'
  }
  if (fields.medicalHistory.length > 2000) errors.medicalHistory = 'Use 2,000 characters or fewer.'
  return { fields, errors }
}
