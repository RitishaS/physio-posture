import { useState } from 'react'
import { Link } from 'react-router'
import { useDemoData } from '../features/demo/DemoDataProvider'
import { emptyFilters, filterHistory, formatRecordedTime } from '../features/assessment/assessmentHistory'
import { postureNames } from '../features/dashboard/dashboardData'

export default function AssessmentHistoryPage({ reports = false }: { reports?: boolean }) {
  const { data } = useDemoData()
  const [filters, setFilters] = useState(emptyFilters)
  const { rows, error } = filterHistory(data, filters)
  function control(key: keyof typeof emptyFilters) {
    return {
      id: 'history-' + key, value: filters[key],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
        setFilters({ ...filters, [key]: event.target.value }),
    }
  }
  const action = reports ? 'Preview Demo Report' : 'View Details'
  return <div className={'patients history-page' + (reports ? ' reports-page' : '')}>
    <header className="patient-bar"><h1>{reports ? 'Reports' : 'Assessment History'}</h1><span className="preview-badge">Demo data only</span></header>
    {reports && <p>Choose an assessment to preview its report. No PDF files have been generated.</p>}
    {!data.assessments.length ? <p role="status">{reports ? 'No assessments available for preview.' : 'No assessments yet.'}</p> :
      <section className="patient-panel roster" aria-label="Assessment records">
        <div className="history-filters">
          <label>Patient name or ID<input {...control('query')} type="search" autoComplete="off" placeholder="Search patients" /></label>
          <label>Assessment type<select {...control('mode')}>
            <option value="">All types</option>
            {Object.entries(postureNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select></label>
          {(['from', 'to'] as const).map(key => <label key={key}>{key === 'from' ? 'From date' : 'To date'}
            <input {...control(key)} type="date" aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'range-error' : undefined} />
          </label>)}
          <button className="patient-clear" onClick={() => setFilters(emptyFilters)}>Clear filters</button>
        </div>
        {error ? <p role="alert" id="range-error">{error}</p> :
          <p role="status">{rows.length ? rows.length + (rows.length === 1 ? ' assessment' : ' assessments') + ' · Newest first'
            : 'No matching assessments. Try another search or clear filters.'}</p>}
        {!!rows.length && <table className="patient-table" role="table" aria-label={reports ? 'Report previews' : 'Assessment history'}>
          <thead role="rowgroup"><tr role="row">
            {['Patient ID', 'Name', 'Type', 'Date and time', reports ? 'Report availability' : 'Action'].map(label =>
              <th key={label} role="columnheader" scope="col">{label}</th>)}
          </tr></thead>
          <tbody role="rowgroup">{rows.map(({ record, patient }) =>
            <tr key={record.id} role="row">
              <td role="cell">{record.patientId}</td>
              <th scope="row" role="rowheader">{patient?.fullName ?? 'Patient unavailable'}</th>
              <td role="cell">{postureNames[record.mode]}</td>
              <td role="cell"><time dateTime={record.assessedAt}>{formatRecordedTime(record.assessedAt)}</time></td>
              <td role="cell">{reports && !patient ? 'Unavailable' : <>
                {reports && <span className="report-status">Preview only</span>}
                <Link to={(reports ? '/reports/' : '/history/') + record.id}
                  aria-label={action + ' for ' + record.patientId + ', ' + record.id}>{action} →</Link>
              </>}</td>
            </tr>)}</tbody>
        </table>}
      </section>}
  </div>
}
