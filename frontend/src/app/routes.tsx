import { Route, Routes } from 'react-router'
import AppLayout from '../layouts/AppLayout'
import LoginPage from '../pages/LoginPage'
import DashboardPage from '../pages/DashboardPage'
import HomePage from '../pages/HomePage'
import PostureAssessmentPage from '../pages/PostureAssessmentPage'
import NotFoundPage from '../pages/NotFoundPage'
import PatientsPage from '../pages/PatientsPage'
import PatientFormPage from '../pages/PatientFormPage'
import PatientProfilePage from '../pages/PatientProfilePage'
import '../pages/Patients.css'
import AssessmentHistoryPage from '../pages/AssessmentHistoryPage'
import AssessmentDetailsPage from '../pages/AssessmentDetailsPage'
import '../pages/AssessmentHistory.css'
import ReportPreviewPage from '../pages/ReportPreviewPage'

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="patients" element={<PatientsPage />} />
        <Route path="patients/new" element={<PatientFormPage />} />
        <Route path="patients/:patientId" element={<PatientProfilePage />} />
        <Route path="patients/:patientId/edit" element={<PatientFormPage />} />
        <Route path="history" element={<AssessmentHistoryPage />} />
        <Route path="history/:assessmentId" element={<AssessmentDetailsPage />} />
        <Route path="reports" element={<AssessmentHistoryPage key="reports" reports />} />
        <Route path="reports/:assessmentId" element={<ReportPreviewPage />} />
        <Route path="assessments" element={<HomePage />} />
        <Route path="assessments/standing" element={<PostureAssessmentPage mode="Standing" />} />
        <Route path="assessments/sitting" element={<PostureAssessmentPage mode="Sitting" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
