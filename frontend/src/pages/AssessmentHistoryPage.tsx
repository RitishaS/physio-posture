import { useState } from 'react'
import { Link } from 'react-router'
import {
  assessmentTypeName, emptyFilters, filterHistory, formatRecordedTime, historyStatus, historyStatuses,
} from '../features/assessment/assessmentHistory'
import { useClinicalWorkspace } from '../features/assessment/clinicalWorkspace'

export default function AssessmentHistoryPage({ reports = false }: { reports?: boolean }) {
  const { data, error: loadError, loading, retry } = useClinicalWorkspace(true)
  const [filters, setFilters] = useState(emptyFilters)
  const { rows, error } = data ? filterHistory(data, filters) : { rows: [], error: undefined }
  function control(key: keyof typeof emptyFilters) {
    return {
      id: 'history-' + key, value: filters[key],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        setFilters({ ...filters, [key]: event.target.value }),
    }
  }
  const action = reports ? 'Preview Report' : 'View Details'
  const columns = reports ? ['Patient ID', 'Name', 'Type', 'Date and time', 'Report'] :
    ['Patient ID', 'Patient Name', 'Date and time', 'Assessment Type', 'Assessment Status', 'Action']
  return <div className={'patients history-page' + (reports ? ' reports-page' : '')}>
    <header className="patient-bar"><h1>{reports ? 'Reports' : 'Assessment History'}</h1></header>
    {reports && <p>Choose an assessment record to review its available details.</p>}
    {loading && <p role="status">Loading clinical records…</p>}
    {loadError !== undefined && <section className="patient-panel">
      <p role="alert">{loadError === 401 || loadError === 403 ? 'Sign in to view clinical records.' :
        'Clinical records could not be loaded.'}</p>
      {loadError === 401 || loadError === 403
        ? <Link className="patient-button primary" to="/login">Sign in</Link>
        : <button className="patient-button" type="button" onClick={retry}>Retry</button>}
    </section>}
    {data && !data.assessments.length && <p role="status">No assessment records found.</p>}
    {data && !!data.assessments.length && <section className="patient-panel roster" aria-label="Assessment records">
      <div className="history-filters">
        <label>Patient name or ID<input {...control('query')} type="search" autoComplete="off" placeholder="Search patients" /></label>
        <label>Assessment type<select {...control('kind')}>
          <option value="">All types</option>
          <option value="full">Full assessment</option>
          <option value="standing">Standing assessment</option>
        </select></label>
        {!reports && <label>Assessment status<select {...control('status')}>
          <option value="">All statuses</option>
          {Object.entries(historyStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>}
        {(['from', 'to'] as const).map(key => <label key={key}>{key === 'from' ? 'From date' : 'To date'}
          <input {...control(key)} type="date" aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'range-error' : undefined} />
        </label>)}
        <button className="patient-clear" type="button" onClick={() => setFilters(emptyFilters)}>Clear filters</button>
      </div>
      {error ? <p role="alert" id="range-error">{error}</p> :
        <p role="status">{rows.length ? rows.length + (rows.length === 1 ? ' assessment' : ' assessments') + ' · Newest first'
          : 'No matching assessments. Try another search or clear filters.'}</p>}
      {!!rows.length && <table className="patient-table" role="table" aria-label={reports ? 'Reports' : 'Assessment history'}>
        <thead role="rowgroup"><tr role="row">
          {columns.map(label =>
            <th key={label} role="columnheader" scope="col">{label}</th>)}
        </tr></thead>
        <tbody role="rowgroup">{rows.map(({ record, patient }) =>
          <tr key={`${record.patientId}:${record.kind}:${record.id}`} role="row">
            <td role="cell">{record.patientId}</td>
            <th scope="row" role="rowheader">{patient?.full_name ?? record.patientName}</th>
            {reports && <td role="cell">{assessmentTypeName(record)}</td>}
            <td role="cell"><time dateTime={record.recorded_at}>{formatRecordedTime(record.recorded_at)}</time></td>
            {!reports && <>
              <td role="cell">{assessmentTypeName(record)}</td>
              <td role="cell" className="history-status">
                <span className="record-status" data-status={historyStatus(record)}>{historyStatuses[historyStatus(record)]}</span>
              </td>
            </>}
            <td role="cell">
              {reports && <span className="report-status">
                <span className="record-status" data-status={historyStatus(record)}>{historyStatuses[historyStatus(record)]}</span>
              </span>}
              <Link to={reports ? '/reports/' + record.id + '?kind=' + record.kind : '/history/' + record.id}
                aria-label={action + ' for ' + record.patientId + ', ' + record.id}>{action} →</Link>
            </td>
          </tr>)}</tbody>
      </table>}
    </section>}
  </div>
}
