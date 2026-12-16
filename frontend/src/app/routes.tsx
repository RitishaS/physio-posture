import { Route, Routes } from 'react-router'
import AppLayout from '../layouts/AppLayout'
import DashboardPage from '../pages/DashboardPage'
import NotFoundPage from '../pages/NotFoundPage'
import PatientsPage, { DemoPatientsPage } from '../pages/PatientsPage'
import PatientFormPage, { DemoPatientFormPage } from '../pages/PatientFormPage'
import PatientProfilePage from '../pages/PatientProfilePage'
import '../pages/Patients.css'
import AssessmentHistoryPage from '../pages/AssessmentHistoryPage'
import AssessmentDetailsPage from '../pages/AssessmentDetailsPage'
import '../pages/AssessmentHistory.css'
import ReportPreviewPage from '../pages/ReportPreviewPage'
import SelfAssessmentPage from '../pages/SelfAssessmentPage'
import ClinicianSignInPage from '../pages/ClinicianSignInPage'
import ClinicalAssessmentPage from '../pages/ClinicalAssessmentPage'

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<ClinicianSignInPage />} />
      <Route path="clinician/sign-in" element={<ClinicianSignInPage />} />
      <Route element={<AppLayout assessmentSession />}>
        <Route path="patients/:patientId/assessment" element={<ClinicalAssessmentPage />} />
      </Route>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="patients" element={<PatientsPage />} />
        <Route path="patients/new" element={<PatientFormPage />} />
        <Route path="patients/:patientId" element={<PatientProfilePage />} />
        <Route path="patients/:patientId/edit" element={<PatientFormPage />} />
        <Route path="demo/patients" element={<DemoPatientsPage />} />
        <Route path="demo/patients/new" element={<DemoPatientFormPage />} />
        <Route path="patients/:patientId/self-assessment" element={<SelfAssessmentPage />} />
        <Route path="history" element={<AssessmentHistoryPage />} />
        <Route path="history/:assessmentId" element={<AssessmentDetailsPage />} />
        <Route path="reports" element={<AssessmentHistoryPage key="reports" reports />} />
        <Route path="reports/:assessmentId" element={<ReportPreviewPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
