import { Link } from 'react-router'
import { useDemoData } from '../demo/DemoDataProvider'
import { postureNames } from '../dashboard/dashboardData'
import { historyFor } from './patientData'

export default function PatientAssessmentHistory({ id }: { id: string }) {
  const { data } = useDemoData()
  const history = historyFor(data.assessments, id)
  return <section className="patient-panel">
    <h2 id="history-title">Assessment history</h2>
    {!history.length ? <p>No assessments yet.</p> : <table aria-labelledby="history-title">
      <thead><tr><th scope="col">Date and time</th><th scope="col">Assessment type</th></tr></thead>
      <tbody>{history.map(row => <tr key={row.id}>
        <th scope="row"><time dateTime={row.assessedAt}>{new Date(row.assessedAt).toLocaleString('en-GB',
          { dateStyle: 'medium', timeStyle: 'short' })}</time></th>
        <td><Link to={'/history/' + row.id}
          aria-label={postureNames[row.mode] + ' details, ' + row.id}>{postureNames[row.mode]}</Link></td>
      </tr>)}</tbody>
    </table>}
  </section>
}
