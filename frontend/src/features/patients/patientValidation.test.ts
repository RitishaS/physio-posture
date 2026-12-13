import { it, expect } from 'vitest'
import { validatePatient } from './patientValidation'
import { emptyFields } from './patientData'

const demo = { ...emptyFields, fullName: '  李  ', dateOfBirth: '2000-02-29' }
const today = new Date(2026, 0, 1)
it('requires name and DOB and allows international names with empty optional fields', () => {
  expect(Object.keys(validatePatient({ ...emptyFields, fullName: '  ' }, today).errors)).toEqual(['fullName', 'dateOfBirth'])
  expect(validatePatient(demo, today).fields.fullName).toBe('李')
  for (const fullName of ['李', 'Zoë O’Neill-Sá', 'आशा', 'نور']) {
    expect(validatePatient({ ...demo, fullName }, today).errors).toEqual({})
  }
})
it.each(['+44 (20) 1234-5678', '1234567', '+123456789012345', ''])('accepts contact format %s', contactNumber => {
  expect(validatePatient({ ...demo, contactNumber }, today).errors).toEqual({})
})
it.each(['123456', '1234567890123456', '123+4567', '+1234567x', '++12345678'])('rejects contact format %s', contactNumber => {
  expect(validatePatient({ ...demo, contactNumber }, today).errors.contactNumber).toBeTruthy()
})
it('rejects invalid dates, emails and excessive lengths', () => {
  const text = 'a'.repeat(2001)
  const result = validatePatient({ ...demo, fullName: text, dateOfBirth: '2026-01-02',
    presentingComplaint: text, medicalHistory: text, email: 'invalid' }, today)
  expect(Object.keys(result.errors)).toHaveLength(5)
  expect(validatePatient({ ...demo, email: 'demo@example.com' }, today).errors).toEqual({})
})
