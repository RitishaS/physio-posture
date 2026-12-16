import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { clinicalApi, ClinicalError, patientGenders, type PatientRecord } from '../auth/clinicalApi'
import { patientDraft, validateClinicalPatient, type PatientDraft } from './clinicalPatientFields'
import { ageAt, localDate } from './patientData'
import { contactHelp } from './patientValidation'

export default function ClinicalPatientForm({ patient, csrf }: { patient?: PatientRecord; csrf: string }) {
  const navigate = useNavigate()
  const [draft, setDraft] = useState(() => patientDraft(patient))
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<number>()
  const activeRequest = useRef<AbortController>(null)
  const today = new Date()
  const { errors, payload } = validateClinicalPatient(draft, today)
  const age = ageAt(draft.dateOfBirth, today)
  const back = patient ? '/patients/' + patient.id : '/patients'

  useEffect(() => () => activeRequest.current?.abort(), [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (activeRequest.current) return
    setSubmitted(true)
    if (Object.keys(errors).length) {
      const first = Object.keys(draft).find(key => errors[key as keyof PatientDraft])
      event.currentTarget.querySelector<HTMLElement>('#' + first)?.focus()
      return
    }
    const request = new AbortController()
    activeRequest.current = request
    setFailure(undefined)
    setSaving(true)
    try {
      const saved = await clinicalApi.savePatient(payload, csrf, patient?.id, request.signal)
      if (!request.signal.aborted) navigate('/patients/' + saved.id, { replace: true })
    } catch (error) {
      if (!request.signal.aborted) setFailure(error instanceof ClinicalError ? error.status : 503)
    } finally {
      activeRequest.current = null
      if (!request.signal.aborted) setSaving(false)
    }
  }

  function field(key: keyof PatientDraft, label: string, type = 'text', maxLength?: number, help?: string) {
    const required = key === 'fullName' || key === 'dateOfBirth'
    const error = submitted && errors[key]
    const props = {
      id: key, required, value: draft[key],
      'aria-invalid': error ? true : undefined,
      'aria-describedby': [help && key + '-help', error && key + '-error'].filter(Boolean).join(' ') || undefined,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const value = event.target.value
        setDraft(previous => ({ ...previous, [key]: value }))
      },
    }
    return <div className={'patient-field ' + key}>
      <label htmlFor={key}>{label} {required ? '*' : <span>(optional)</span>}</label>
      {type === 'textarea' ? <textarea {...props} rows={3} maxLength={maxLength} /> :
        type === 'select' ? <select {...props}>
          <option value="">Select gender</option>
          {patientGenders.map(value => <option key={value}>{value}</option>)}
        </select> : <input {...props} type={type === 'decimal' ? 'text' : type} maxLength={maxLength}
          max={type === 'date' ? localDate(today) : undefined} inputMode={type === 'decimal' ? 'decimal' : undefined} />}
      {key === 'dateOfBirth' && <small aria-live="polite">{age === undefined ? '' : `Age: ${age} ${age === 1 ? 'year' : 'years'}`}</small>}
      {help && <small id={key + '-help'}>{help}</small>}
      {error && <small className="patient-error" id={key + '-error'} role="alert">{error}</small>}
    </div>
  }

  const failureMessage = failure === 401 || failure === 403 ? 'Sign in again to save patient information.' :
    failure === 404 ? 'This patient record is no longer available.' :
      failure === 422 ? 'Some information was rejected. Check the date and field values, then try again.' :
        'The patient record couldn’t be saved. Try again.'

  return <form noValidate autoComplete="off" onSubmit={save} aria-busy={saving}>
    <section className="patient-panel">
      <h2>Personal information</h2>
      <p>Fields marked * are required.</p>
      <div className="patient-grid">
        {field('fullName', 'Patient name', 'text', 120)}
        {field('dateOfBirth', 'Date of birth', 'date')}
        {field('gender', 'Gender', 'select')}
        {field('contactNumber', 'Contact number', 'tel', 40, contactHelp)}
        {field('height', 'Height (cm)', 'decimal')}
        {field('weight', 'Weight (kg)', 'decimal')}
      </div>
    </section>
    <section className="patient-panel">
      <h2>Clinical information</h2>
      {field('medicalHistory', 'Medical history', 'textarea', 2000)}
      {field('healthIssues', 'Existing health issues', 'textarea', 2000)}
      {field('painLevel', 'Pain level', 'text', 200, 'Record the patient’s own rating or description, if applicable.')}
    </section>
    {failure !== undefined && <div className="patient-panel">
      <p role="alert">{failureMessage}</p>
      {(failure === 401 || failure === 403) && <Link to="/clinician/sign-in"
        state={{ patientId: patient?.id, patientForm: true }}>Sign in</Link>}
    </div>}
    <div className="patient-actions">
      <Link className="patient-button" to={back} replace>Cancel</Link>
      <button className="patient-button primary" type="submit" disabled={saving}>
        {saving ? 'Saving…' : patient ? 'Save Changes' : 'Save Patient'}
      </button>
    </div>
  </form>
}
