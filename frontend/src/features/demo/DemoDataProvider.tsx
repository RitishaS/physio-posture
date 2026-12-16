import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createDemoData, type DashboardData } from '../dashboard/dashboardData'
import { newPatient, nextNumber, type PatientFields } from '../patients/patientData'
import type { SelfAssessmentConfig } from '../self-assessment/selfAssessment'

interface DemoStore {
  data: DashboardData
  today: Date
  addPatient: (fields: PatientFields) => string
  updatePatient: (id: string, fields: PatientFields) => void
  selfAssessments: Record<string, SelfAssessmentConfig>
  updateSelfAssessment: (id: string, config: SelfAssessmentConfig) => void
}

const DemoContext = createContext<DemoStore | null>(null)

export function useDemoData() {
  const store = useContext(DemoContext)
  if (!store) throw new Error('Missing DemoDataProvider')
  return store
}

export default function DemoDataProvider({ children, initial }: { children: ReactNode; initial?: DashboardData }) {
  const [today, setToday] = useState(() => new Date())
  const [data, setData] = useState(() => initial ?? createDemoData(today))
  const [selfAssessments, setSelfAssessments] = useState<Record<string, SelfAssessmentConfig>>({})
  const sequence = useRef(nextNumber(data.patients))

  useEffect(() => {
    const midnight = new Date(today)
    midnight.setHours(24, 0, 0, 0)
    const timer = setTimeout(() => setToday(new Date()), midnight.getTime() - Date.now())
    return () => clearTimeout(timer)
  }, [today])

  function addPatient(fields: PatientFields) {
    const patient = newPatient(sequence.current++, fields)
    setData(previous => ({ ...previous, patients: [...previous.patients, patient] }))
    return patient.id
  }

  function updatePatient(id: string, fields: PatientFields) {
    setData(previous => ({
      ...previous,
      patients: previous.patients.map(patient => patient.id === id
        ? { ...patient, ...fields, id }
        : patient),
    }))
  }

  function updateSelfAssessment(id: string, config: SelfAssessmentConfig) {
    setSelfAssessments(previous => ({ ...previous, [id]: config }))
  }

  return <DemoContext.Provider value={{ data, today, addPatient, updatePatient, selfAssessments, updateSelfAssessment }}>
    {children}
  </DemoContext.Provider>
}
