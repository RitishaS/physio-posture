import type { DemoAssessment } from '../dashboard/dashboardData'

export const emptyFields = {
  fullName: '', dateOfBirth: '', gender: '', contactNumber: '', email: '',
  medicalHistory: '', presentingComplaint: '',
}
export type PatientFields = typeof emptyFields
export type DemoPatient = Readonly<PatientFields & {
  id: string
  cameraConsent: 'Not recorded'
  imageConsent: 'Not recorded'
}>

export function newPatient(number: number, fields: PatientFields): DemoPatient {
  return { ...fields, id: 'DEMO-' + String(number).padStart(3, '0'),
    cameraConsent: 'Not recorded', imageConsent: 'Not recorded' }
}

export function demoPatients() {
  return [
    ['Asha Mehta', '1992-04-12', 'Female', 'Discomfort while sitting'],
    ['Rohan Das', '1984-09-23', 'Male', ''],
    ['Maya Chen', '1998-03-05', 'Female', 'Shoulder stiffness'],
    ['Daniel Silva', '1975-12-30', 'Male', ''],
    ['Noor Khan', '1991-01-28', '', ''],
    ['Elena Martín', '1987-06-18', 'Female', ''],
    ['Kabir Rao', '1995-11-14', 'Male', ''],
    ['Sam Lee', '2000-08-02', '', ''],
  ].map(([fullName, dateOfBirth, gender, presentingComplaint], i) =>
    newPatient(i + 1, {
      ...emptyFields, fullName, dateOfBirth, gender, presentingComplaint,
      email: i % 2 ? '' : 'demo' + (i + 1) + '@example.com',
      medicalHistory: i === 0 ? 'Previous physiotherapy for a shoulder injury.' : '',
    }))
}

export function nextNumber(records: readonly DemoPatient[]) {
  return records.reduce((next, { id }) => Math.max(next, Number(id.slice(5)) + 1), 1)
}

export function localDate(date: Date) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
}

export function ageAt(dob: string, today: Date): number | undefined {
  const now = localDate(today)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || dob.startsWith('0000') || dob > now) return
  const [year, month, day] = dob.split('-').map(Number)
  const candidate = new Date(0)
  candidate.setHours(12, 0, 0, 0)
  candidate.setFullYear(year, month - 1, day)
  if (localDate(candidate) !== dob) return
  return today.getFullYear() - year - Number(now.slice(5) < dob.slice(5))
}

export function searchPatients(patients: readonly DemoPatient[], query: string) {
  const term = query.trim().normalize().toLowerCase()
  return patients.filter(p => [p.fullName, p.id].some(value => value.normalize().toLowerCase().includes(term)))
}

export function historyFor(rows: readonly DemoAssessment[], id: string) {
  return rows.filter(row => row.patientId === id)
    .sort((a, b) => Date.parse(b.assessedAt) - Date.parse(a.assessedAt))
}
