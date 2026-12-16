import { expect, it } from 'vitest'
import { patientDraft, validateClinicalPatient } from './clinicalPatientFields'

const today = new Date(2026, 11, 16)

it('maps the patient form to the clinical record and preserves blank optional fields as null', () => {
  const draft = patientDraft({ id: 'record-id', full_name: 'Sample Patient', date_of_birth: '1990-04-15',
    gender: 'Other', contact_number: '+1 (202) 555-0100', height_cm: 172.4, weight_kg: 68.2,
    medical_history: 'Prior surgery', health_issues: 'Reported shoulder discomfort', pain_level: '0/10 today' })
  const result = validateClinicalPatient({ ...draft, contactNumber: '', painLevel: '  ' }, today)
  expect(result.errors).toEqual({})
  expect(result.payload).toEqual({ full_name: 'Sample Patient', date_of_birth: '1990-04-15', gender: 'Other',
    contact_number: null, height_cm: 172.4, weight_kg: 68.2, medical_history: 'Prior surgery',
    health_issues: 'Reported shoulder discomfort', pain_level: null })
})

it('reports missing identity, invalid contact and nonpositive or nonfinite measurements', () => {
  const { errors } = validateClinicalPatient({ ...patientDraft(), dateOfBirth: '2090-01-01',
    contactNumber: '123', height: '0', weight: 'Infinity', healthIssues: 'x'.repeat(2001) }, today)
  expect(Object.keys(errors).sort()).toEqual(['contactNumber', 'dateOfBirth', 'fullName', 'healthIssues', 'height', 'weight'])
})
