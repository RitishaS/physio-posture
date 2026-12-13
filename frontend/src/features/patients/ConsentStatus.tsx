import type { DemoPatient } from './patientData'

export default function ConsentStatus({ patient, compact = false }: { patient: DemoPatient; compact?: boolean }) {
  return <section className={compact ? 'assessment-consent' : 'patient-panel consent'}>
    <h2>Consent status</h2>
    <dl>
      <div><dt>Camera access</dt><dd>{patient.cameraConsent}</dd></div>
      <div><dt>Image snapshots</dt><dd>{patient.imageConsent}</dd></div>
    </dl>
    <p>Demo status only. No actual consent has been collected or recorded.</p>
  </section>
}
