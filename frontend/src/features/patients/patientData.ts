export const emptyFields = {
  fullName: '', dateOfBirth: '', gender: '', contactNumber: '', medicalHistory: '',
}
export type PatientFields = typeof emptyFields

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
