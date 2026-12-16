import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useDemoData } from '../demo/DemoDataProvider'
import { ageAt, emptyFields, localDate, type DemoPatient, type PatientFields } from './patientData'
import { contactHelp, validatePatient } from './patientValidation'

export default function PatientForm({ patient }: { patient?: DemoPatient }) {
  const { today, addPatient, updatePatient } = useDemoData()
  const navigate = useNavigate()
  const [draft, setDraft] = useState<PatientFields>(patient ?? emptyFields)
  const [submitted, setSubmitted] = useState(false)
  const saving = useRef(false)
  const age = ageAt(draft.dateOfBirth, today)
  const { fields, errors } = validatePatient(draft, today)

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current) return
    setSubmitted(true)
    const first = Object.keys(errors)[0]
    if (first) {
      event.currentTarget.querySelector<HTMLElement>('#' + first)?.focus()
      return
    }
    saving.current = true
    if (patient) updatePatient(patient.id, fields)
    const id = patient?.id ?? addPatient(fields)
    navigate('/patients/' + id, { replace: true })
  }

  function field(key: keyof PatientFields, label: string, type = 'text') {
    const required = key === 'fullName' || key === 'dateOfBirth'
    const error = submitted && errors[key]
    const help = key === 'contactNumber' ? contactHelp : undefined
    const props = {
      id: key, required, value: draft[key],
      'aria-invalid': error ? true : undefined,
      'aria-describedby': [help && key + '-help', error && key + '-error'].filter(Boolean).join(' ') || undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
        setDraft({ ...draft, [key]: event.target.value }),
    }
    return <div className={'patient-field ' + key}>
      <label htmlFor={key}>{label} {required ? '*' : <span>(optional)</span>}</label>
      {type === 'textarea' ? <textarea {...props} rows={3} maxLength={2000} /> :
        type === 'select' ? <select {...props}>
          <option value="">Select gender</option>
          {['Female', 'Male', 'Non-binary', 'Other', 'Prefer not to say'].map(value => <option key={value}>{value}</option>)}
        </select> : <input {...props} type={type} max={type === 'date' ? localDate(today) : undefined}
          maxLength={key === 'fullName' ? 120 : undefined} />}
      {key === 'dateOfBirth' && <small aria-live="polite">{age === undefined ? '' : 'Age: ' + age + (age === 1 ? ' year' : ' years')}</small>}
      {help && <small id={key + '-help'}>{help}</small>}
      {error && <small className="patient-error" role="alert" id={key + '-error'}>{error}</small>}
    </div>
  }

  return <form autoComplete="off" noValidate onSubmit={save}>
    <section className="patient-panel">
      <h2>Personal information</h2>
      <p>Fields marked * are required.</p>
      <div className="patient-grid">
        {field('fullName', 'Full name')}
        {field('dateOfBirth', 'Date of birth', 'date')}
        {field('gender', 'Gender', 'select')}
        {field('contactNumber', 'Contact number', 'tel')}
        {field('email', 'Email', 'email')}
      </div>
    </section>
    <section className="patient-panel">
      <h2>Clinical information</h2>
      {field('presentingComplaint', 'Presenting complaint', 'textarea')}
      {field('medicalHistory', 'Relevant medical history', 'textarea')}
    </section>
    <div className="patient-actions">
      <Link className="patient-button" to={patient ? '/patients/' + patient.id : '/demo/patients'} replace>Cancel</Link>
      <button className="patient-button primary" type="submit">{patient ? 'Save Changes' : 'Save Patient'}</button>
    </div>
  </form>
}
