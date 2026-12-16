import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ClinicalError } from '../auth/clinicalApi'
import { assessmentNames, maxDurationSeconds, moveStep, staticPosture, validDuration } from './selfAssessment'
import type { SelfAssessmentConfig } from './selfAssessment'

interface DraftStep {
  key: number
  assessmentId: string
  duration: string
  flexibilityType: string
}

interface Props {
  config: SelfAssessmentConfig
  profilePath: string
  save: (config: SelfAssessmentConfig) => Promise<SelfAssessmentConfig>
  reload?: () => void
  signIn?: { patientId: string; selfAssessment: true }
}

export default function SelfAssessmentEditor({ config, profilePath, save, reload, signIn }: Props) {
  const nextKey = useRef(config.steps.length)
  const [rows, setRows] = useState<DraftStep[]>(() => config.steps.map((step, index) => ({
    key: index, assessmentId: step.assessment_id,
    duration: String(step.duration_seconds), flexibilityType: step.flexibility_type ?? '',
  })))
  const [revision, setRevision] = useState(config.revision)
  const [selection, setSelection] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'conflict' | 'sign-in' | 'invalid' | 'error'>('idle')
  const busy = status === 'saving'

  function revise(next: DraftStep[]) {
    setRows(next)
    if (status === 'saved') setStatus('idle')
  }

  function edit(key: number, changes: Partial<Pick<DraftStep, 'duration' | 'flexibilityType'>>) {
    revise(rows.map(row => row.key === key ? { ...row, ...changes } : row))
  }

  function add() {
    if (!selection) return
    revise([...rows, { key: nextKey.current++, assessmentId: selection, duration: '', flexibilityType: '' }])
    setSelection('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (rows.some(row => !validDuration(Number(row.duration)))) {
      setStatus('invalid')
      return
    }
    setStatus('saving')
    try {
      const saved = await save({ revision, steps: rows.map((row, index) => ({
        assessment_id: row.assessmentId,
        sequence: index + 1,
        duration_seconds: Number(row.duration),
        flexibility_type: row.flexibilityType || null,
      })) })
      setRevision(saved.revision)
      setStatus('saved')
    } catch (error) {
      if (error instanceof ClinicalError && error.status === 409) setStatus('conflict')
      else if (error instanceof ClinicalError && error.status === 401) setStatus('sign-in')
      else setStatus('error')
    }
  }

  return <form className="patient-panel self-editor" onSubmit={submit}>
    <fieldset disabled={busy}>
      <div className="patient-bar self-editor-heading">
        <h2>{staticPosture.name}</h2>
        <div className="self-add">
          <select aria-label="Assessment name" value={selection} onChange={event => setSelection(event.target.value)}>
            <option value="">Select an assessment</option>
            {staticPosture.groups.map(group => <optgroup key={group.name} label={group.name}>
              {group.assessments.map(assessment => <option key={assessment.id} value={assessment.id}>{assessment.name}</option>)}
            </optgroup>)}
          </select>
          <button type="button" className="patient-button" disabled={!selection} onClick={add}>Add New</button>
        </div>
      </div>
      <div className="self-table-scroll" role="region" aria-label="Assessment steps" tabIndex={0}>
        <table>
          <thead><tr>
            <th scope="col">Asana / Assessment Name</th>
            <th scope="col">Sequence</th>
            <th scope="col">Duration (Sec)</th>
            <th scope="col">Flexibility Type</th>
            <th scope="col">Action</th>
          </tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={5} className="self-empty">No assessments added.</td></tr>}
            {rows.map((row, index) => {
              const name = assessmentNames.get(row.assessmentId) ?? row.assessmentId
              return <tr key={row.key}>
                <th scope="row">{name}</th>
                <td><select aria-label={`Sequence for ${name}, row ${index + 1}`} value={index + 1}
                  onChange={event => revise(moveStep(rows, index, Number(event.target.value) - 1))}>
                  {rows.map((_, position) => <option key={position + 1} value={position + 1}>{position + 1}</option>)}
                </select></td>
                <td><input type="number" min={1} max={maxDurationSeconds} step={1} required inputMode="numeric"
                  aria-label={`Duration in seconds for ${name}, row ${index + 1}`} value={row.duration}
                  onChange={event => edit(row.key, { duration: event.target.value })} /></td>
                <td><select aria-label={`Flexibility type for ${name}, row ${index + 1}`} value={row.flexibilityType}
                  onChange={event => edit(row.key, { flexibilityType: event.target.value })}>
                  <option value="">Unspecified</option>
                  {staticPosture.flexibilityTypes.map(type => <option key={type.id} value={type.id}>{type.name}</option>)}
                </select></td>
                <td><button type="button" className="patient-clear self-delete" aria-label={`Delete ${name}, row ${index + 1}`}
                  onClick={() => revise(rows.filter(item => item.key !== row.key))}>Delete</button></td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
    </fieldset>
    {status === 'saved' && <p role="status">Self-assessment saved.</p>}
    {status === 'invalid' && <p role="alert">Enter a positive whole number of seconds for every assessment.</p>}
    {status === 'conflict' && <div className="self-feedback">
      <p role="alert">This list was updated elsewhere. Reload the saved list to continue editing.</p>
      <button type="button" className="patient-button" onClick={reload}>Reload saved list</button>
    </div>}
    {status === 'sign-in' && <p role="alert">Your clinician session expired. <Link to="/clinician/sign-in" state={signIn}>Sign in</Link></p>}
    {status === 'error' && <p role="alert">The list couldn’t be saved. Your edits are still here. Try again.</p>}
    <div className="patient-actions self-footer">
      <Link className="patient-button" to={profilePath} aria-disabled={busy} onClick={event => { if (busy) event.preventDefault() }}>Close</Link>
      <button className="patient-button primary" type="submit" disabled={busy || status === 'conflict' || status === 'sign-in'}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </div>
  </form>
}
