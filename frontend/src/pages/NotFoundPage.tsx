import { Link } from 'react-router'

export default function NotFoundPage() {
  return (
    <>
      <h1>Page not found</h1>
      <p>Check the address or return to the dashboard.</p>
      <Link className="back" to="/">← Back to dashboard</Link>
    </>
  )
}
