import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useDemoData } from '../features/demo/DemoDataProvider'
import { searchPatients } from '../features/patients/patientData'
import PatientTable from '../features/patients/PatientTable'
import DemoDataNotice from '../features/patients/DemoDataNotice'

export default function PatientsPage() {
  const { data } = useDemoData()
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const matches = searchPatients(data.patients, query)
  return <div className="patients">
    <header className="patient-bar">
      <h1>Patients</h1>
      <Link className="patient-button primary" to="/patients/new"><span aria-hidden="true">+</span> Add Patient</Link>
    </header>
    <DemoDataNotice />
    {!data.patients.length ? <section className="patient-panel">
      <h2>No patients yet</h2><p>Add a demo patient to get started.</p>
      <Link to="/patients/new">Add Patient</Link>
    </section> : <section className="patient-panel roster" aria-label="Patient directory">
      <div className="patient-bar">
        <label className="patient-search">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="10" cy="10" r="6.5" /><path d="m15 15 6 6" />
          </svg>
          <input type="search" ref={search} autoComplete="off" aria-label="Search by patient name or ID"
            placeholder="Search by name or ID" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        {query && <button className="patient-clear" onClick={() => {
          setQuery('')
          search.current?.focus()
        }}>Clear search</button>}
        <p role="status">{matches.length} {matches.length === 1 ? 'patient' : 'patients'}</p>
      </div>
      {matches.length ? <PatientTable patients={matches} /> : <div className="patient-empty">
        <h2>No matching patients</h2><p>Try another patient name or ID.</p>
      </div>}
    </section>}
  </div>
}
