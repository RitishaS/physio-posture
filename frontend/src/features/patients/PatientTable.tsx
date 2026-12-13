import { Link } from 'react-router'
import { useDemoData } from '../demo/DemoDataProvider'
import { postureNames } from '../dashboard/dashboardData'
import { ageAt, historyFor, type DemoPatient } from './patientData'

export default function PatientTable({ patients }: { patients: readonly DemoPatient[] }) {
  const { data, today } = useDemoData()
  return <table className="patient-table" aria-label="Patients" role="table">
    <thead role="rowgroup"><tr role="row">
      {['Patient ID', 'Name', 'Age', 'Last assessment', 'Action'].map(title =>
        <th role="columnheader" key={title} scope="col">{title}</th>)}
    </tr></thead>
    <tbody role="rowgroup">{patients.map(patient => {
      const latest = historyFor(data.assessments, patient.id)[0]
      return <tr key={patient.id} role="row">
        <td role="cell">{patient.id}</td>
        <th role="rowheader" scope="row">{patient.fullName}</th>
        <td role="cell"><span className="mobile-label" aria-hidden="true">Age </span>{ageAt(patient.dateOfBirth, today)}</td>
        <td role="cell"><span className="mobile-label" aria-hidden="true">Last assessment </span>
          {latest ? <><time dateTime={latest.assessedAt}>{new Date(latest.assessedAt).toLocaleDateString('en-GB',
            { day: 'numeric', month: 'short', year: 'numeric' })}</time> · {postureNames[latest.mode]}</> : 'No assessments yet'}
        </td>
        <td role="cell"><Link to={'/patients/' + patient.id}
          aria-label={'View Profile for ' + patient.fullName + ', ' + patient.id}>View Profile <span aria-hidden="true">→</span></Link></td>
      </tr>
    })}</tbody>
  </table>
}
