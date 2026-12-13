import { demoPatients, type DemoPatient } from '../patients/patientData'

export type AssessmentMode = 'standing' | 'sitting'

export interface DemoAssessment {
  readonly id: string
  readonly patientId: string
  readonly mode: AssessmentMode
  readonly assessedAt: string
}

export interface DashboardData {
  readonly patients: readonly DemoPatient[]
  readonly assessments: readonly DemoAssessment[]
}

export const postureNames = { standing: 'Standing', sitting: 'Sitting' } as const

export function createDemoData(reference: Date): DashboardData {
  const patients = demoPatients()
  // Local calendar offsets avoid assuming every day lasts exactly 24 hours.
  const schedule: [number, AssessmentMode, number, number, number][] = [
    [8, 'standing', 0, 11, 30],
    [5, 'sitting', 0, 10, 15],
    [3, 'standing', 0, 9, 30],
    [2, 'sitting', 1, 16, 0],
    [6, 'standing', 1, 14, 20],
    [1, 'sitting', 2, 12, 10],
    [7, 'standing', 2, 9, 0],
    [4, 'sitting', 3, 15, 30],
    [3, 'sitting', 4, 11, 0],
    [2, 'standing', 5, 10, 30],
    [8, 'sitting', 6, 14, 0],
    [1, 'standing', 7, 9, 15],
  ]
  const assessments = schedule.map(([patient, mode, daysAgo, hour, minute], index) => {
    const date = new Date(reference)
    date.setDate(reference.getDate() - daysAgo)
    date.setHours(hour, minute, 0, 0)
    // Keep all twelve examples in the past, even early in the morning.
    if (date > reference) date.setDate(date.getDate() - 1)
    return {
      id: 'EXAMPLE-' + (index + 1),
      patientId: patients[patient - 1].id,
      mode,
      assessedAt: date.toISOString(),
    }
  })
  return { patients, assessments }
}

export function summarizeDashboard({ patients, assessments }: DashboardData, reference: Date) {
  const today = reference.toDateString()
  return {
    totalPatients: patients.length,
    totalAssessments: assessments.length,
    todaysAssessments: assessments.filter(row => new Date(row.assessedAt).toDateString() === today).length,
    recentAssessments: [...assessments]
      .sort((a, b) => Date.parse(b.assessedAt) - Date.parse(a.assessedAt))
      .slice(0, 5),
  }
}
