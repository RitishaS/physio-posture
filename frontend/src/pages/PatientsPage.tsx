import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { clinicalApi, ClinicalError, patientGenders, type ClinicalPatient, type PatientSearch } from '../features/auth/clinicalApi'
import { ageAt } from '../features/patients/patientData'

const pageSize = 50
const emptySearch: PatientSearch = { query: '' }

export default function PatientsPage() {
  const navigate = useNavigate()
  const [draft, setDraft] = useState(emptySearch)
  const [search, setSearch] = useState(emptySearch)
  const [patients, setPatients] = useState<ClinicalPatient[]>()
  const [error, setError] = useState<number>()
  const [csrf, setCsrf] = useState<string>()
  const [signingOut, setSigningOut] = useState(false)
  const [logoutError, setLogoutError] = useState(false)
  const offset = search.offset ?? 0

  useEffect(() => {
    const request = new AbortController()
    void clinicalApi.session(request.signal).then(session => {
      if (!request.signal.aborted) setCsrf(session.csrf_token)
      return clinicalApi.search({ ...search, limit: pageSize + 1 }, session.csrf_token, request.signal)
    }).then(records => {
      if (!request.signal.aborted) setPatients(records)
    }).catch(failure => {
      if (!request.signal.aborted) setError(failure instanceof ClinicalError ? failure.status : 503)
    })
    return () => request.abort()
  }, [search])

  function load(next: PatientSearch) {
    setPatients(undefined)
    setError(undefined)
    setSearch({ ...next })
  }

  async function signOut() {
    if (!csrf || signingOut) return
    setSigningOut(true)
    setLogoutError(false)
    try {
      await clinicalApi.logout(csrf)
      navigate('/login', { replace: true })
    } catch (failure) {
      if (failure instanceof ClinicalError && failure.status === 401) navigate('/login', { replace: true })
      else setLogoutError(true)
    } finally {
      setSigningOut(false)
    }
  }

  const filtering = Boolean(search.query || search.gender || search.assessments)
  const today = new Date()
  return <div className="patients">
    <header className="patient-bar">
      <h1>Patients</h1>
      <div className="patient-actions">
        {csrf && <button type="button" className="patient-button" disabled={signingOut} onClick={() => void signOut()}>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>}
        <Link className="patient-button primary" to="/patients/new"><span aria-hidden="true">+</span> Add Patient</Link>
      </div>
    </header>
    {logoutError && <p role="alert">Sign-out failed. Try again.</p>}
    {error !== undefined ? <section className="patient-panel">
      <p role="alert">{error === 401 ? 'Sign in to view and manage patient records.' :
        error === 403 ? 'Your session couldn’t access the directory. Sign in again.' :
          'The patient directory couldn’t be loaded.'}</p>
      <div className="patient-actions">
        {error === 401 || error === 403 ? <Link className="patient-button primary" to="/clinician/sign-in">Sign in</Link> :
          <button className="patient-button" type="button" onClick={() => load(search)}>Retry</button>}
      </div>
    </section> : <section className="patient-panel roster clinical-roster" aria-label="Patient directory" aria-busy={!patients}>
      <form className="patient-bar patient-filters" onSubmit={event => { event.preventDefault(); load(draft) }}>
        <label className="patient-search">Search by patient name or ID
          <input type="search" value={draft.query} maxLength={120} autoComplete="off"
            onChange={event => setDraft({ ...draft, query: event.target.value })} />
        </label>
        <label>Gender
          <select value={draft.gender ?? ''} onChange={event => setDraft({ ...draft,
            gender: (event.target.value || undefined) as PatientSearch['gender'],
          })}>
            <option value="">All genders</option>
            <option value="not_recorded">Gender not recorded</option>
            {patientGenders.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label>Assessment history
          <select value={draft.assessments ?? ''} onChange={event => setDraft({ ...draft,
            assessments: (event.target.value || undefined) as PatientSearch['assessments'],
          })}>
            <option value="">Any assessment history</option>
            <option value="with">With past assessments</option>
            <option value="without">Without past assessments</option>
          </select>
        </label>
        <div className="patient-actions">
          <button className="patient-button primary" type="submit">Search</button>
          <button className="patient-clear" type="button" onClick={() => { setDraft(emptySearch); load(emptySearch) }}>
            Clear filters
          </button>
        </div>
      </form>
      {!patients ? <p className="patient-empty" role="status">Loading patients…</p> : patients.length ? <>
        <table className="patient-table" aria-label="Patients" role="table">
          <thead role="rowgroup"><tr role="row">
            {['Patient ID', 'Name', 'Age', 'Gender', 'Action'].map(title =>
              <th role="columnheader" key={title} scope="col">{title}</th>)}
          </tr></thead>
          <tbody role="rowgroup">{patients.slice(0, pageSize).map(patient => <tr key={patient.id} role="row">
            <td role="cell">{patient.id}</td>
            <th role="rowheader" scope="row">{patient.full_name}</th>
            <td role="cell"><span className="mobile-label" aria-hidden="true">Age </span>{ageAt(patient.date_of_birth, today)}</td>
            <td role="cell"><span className="mobile-label" aria-hidden="true">Gender </span>{patient.gender ?? 'Not recorded'}</td>
            <td role="cell"><Link to={'/patients/' + patient.id} aria-label={'View Profile for ' + patient.full_name}>
              View Profile <span aria-hidden="true">→</span>
            </Link></td>
          </tr>)}</tbody>
        </table>
        <div className="patient-bar">
          <p role="status">Showing patients {offset + 1}–{offset + Math.min(patients.length, pageSize)}</p>
          {(offset > 0 || patients.length > pageSize) && <div className="patient-actions">
            <button className="patient-button" type="button" disabled={offset === 0}
              onClick={() => load({ ...search, offset: offset - pageSize })}>Previous page</button>
            <button className="patient-button" type="button" disabled={patients.length <= pageSize}
              onClick={() => load({ ...search, offset: offset + pageSize })}>Next page</button>
          </div>}
        </div>
      </> : <div className="patient-empty" role="status">
        <h2>{filtering || offset ? 'No matching patients' : 'No patients yet'}</h2>
        {offset > 0 ? <button className="patient-button" type="button"
          onClick={() => load({ ...search, offset: offset - pageSize })}>Previous page</button> :
          <p>{filtering ? 'Try another name, ID, or filter.' : 'Add a patient to get started.'}</p>}
      </div>}
    </section>}
  </div>
}
