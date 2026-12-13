import { Link } from 'react-router'
import { postureNames, type DemoAssessment } from './dashboardData'

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

export default function RecentAssessments({ rows }: { rows: readonly DemoAssessment[] }) {
  return (
    <section className="recent dashboard-surface">
      <h2 id="recent-title">Recent assessments</h2>
      {!rows.length ? <p>No assessments yet.</p> : (
        <table aria-labelledby="recent-title" aria-describedby="demo-note">
          <thead>
            <tr><th scope="col">Patient ID</th><th scope="col">Assessment</th><th scope="col">Date and time</th></tr>
          </thead>
          <tbody>
            {rows.map(row => {
              const date = new Date(row.assessedAt)
              return (
                <tr key={row.id}>
                  <th scope="row">{row.patientId}</th>
                  <td><Link to={'/history/' + row.id}
                    aria-label={postureNames[row.mode] + ' details for ' + row.patientId + ', ' + row.id}>
                    {postureNames[row.mode]}</Link></td>
                  <td><time dateTime={row.assessedAt}>
                    {dateFormat.format(date)} <span>{timeFormat.format(date)}</span>
                  </time></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
