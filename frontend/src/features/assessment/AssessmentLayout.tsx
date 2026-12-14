import { useReducer, useRef, useState } from 'react'
import AssessmentReview from './AssessmentReview'
import { useLocation, useNavigate } from 'react-router'
import { useDemoData } from '../demo/DemoDataProvider'
import ConsentStatus from '../patients/ConsentStatus'
import type { DemoPatient } from '../patients/patientData'
import type { AssessmentConfig } from './assessmentConfig'
import { assessmentReducer, initialState, type Action, type AssessmentState } from './assessmentState'
import AssessmentHeader from './AssessmentHeader'
import CameraViewSelector from './CameraViewSelector'
import CameraPreview from './CameraPreview'
import VisualizationControls from './VisualizationControls'
import MeasurementSelector from './MeasurementSelector'
import AssessmentActions from './AssessmentActions'
import './Assessment.css'

export default function AssessmentLayout({ config }: { config: AssessmentConfig }) {
  const { data } = useDemoData()
  const { state, pathname } = useLocation()
  const navigate = useNavigate()
  const patient = data.patients.find(row => row.id === state)
  return <div className="assessment">
    <AssessmentHeader title={config.title} patients={data.patients} patient={patient}
      expired={state != null && !patient} onSelect={id => {
        if (data.patients.some(row => row.id === id)) navigate(pathname, { state: id, replace: true })
      }} />
    {/* Remount the draft on identity changes without moving focus off the patient selector. */}
    <Workspace key={patient?.id} config={config} patient={patient} />
  </div>
}

function Workspace({ config, patient }: { config: AssessmentConfig; patient?: DemoPatient }) {
  const [reviewing, setReviewing] = useState(false)
  const preview = useRef<HTMLButtonElement>(null)
  const [state, dispatch] = useReducer((current: AssessmentState, action: Action) =>
    assessmentReducer(config, current, action), initialState)
  return <>
    {/* Keep the draft on Back. Patient and mode keys above this component handle identity changes. */}
    {patient && <AssessmentReview key={[state.view, ...state.selected].join(':')}
      open={reviewing} patient={patient} title={config.title} view={state.view} selected={state.selected}
      onBack={() => {
        setReviewing(false)
        requestAnimationFrame(() => preview.current?.focus())
      }} />}
    {!reviewing && <div className="assessment-workspace">
      <CameraViewSelector view={state.view} disabled={!patient} dispatch={dispatch} />
      <CameraPreview mode={config.mode} view={state.view} preferences={state.preferences} enabled={Boolean(patient)} />
      <MeasurementSelector options={config.options[state.view]} selected={state.selected}
        disabled={!patient} dispatch={dispatch} />
      <aside className="assessment-settings" aria-label="Preview settings">
        <VisualizationControls preferences={state.preferences} disabled={!patient} dispatch={dispatch} />
        {patient ? <ConsentStatus patient={patient} compact /> :
          <p>Select a patient to see camera and image consent status.</p>}
      </aside>
    </div>}
    {!reviewing && <AssessmentActions patientId={patient?.id} previewRef={preview}
      onPreview={() => { if (patient) setReviewing(true) }} />}
  </>
}
