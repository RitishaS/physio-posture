import { Link } from 'react-router'
import './HomePage.css'

function PostureIllustration({ seated }: { seated: boolean }) {
  const skin = 'var(--art-skin)'
  return (
    <svg className="figure" viewBox="0 0 280 220" aria-hidden="true">
      <circle cx="140" cy="110" r="96" fill="var(--color-primary-soft)" />
      <circle cx="140" cy="110" r="85" fill="none" stroke="var(--art-highlight)" strokeDasharray="2 5" />
      <ellipse cx="140" cy="206" rx="80" ry="4" fill="var(--art-shadow)" />
      <g transform={seated ? 'translate(-22 16) scale(.92)' : 'translate(0 2)'}>
        {seated && <g stroke="var(--color-brand)" strokeWidth="5" strokeLinecap="round" fill="none">
          <path d="M111 128l-6 77m50-77 6 77" />
          <path d="M100 77l3 47q0 5 5 5h54" strokeWidth="9" stroke="var(--art-highlight)" />
        </g>}
        <path fill={skin} d="M136 51l2-16-4-13 14-9 11 10v9l4 7-4 1q0 10-6 9l-6-1-1 10Z" />
        <path fill="var(--art-hair)" d="M127 24q-9-8-15 4t-14 32q19-1 23-25l10-6Zm9 18q-16-7-11-21t24-11q10 2 12 14l-10-3q-1 8-8 12-7-8-6 3Z" />
        <path stroke="var(--art-highlight)" strokeWidth="3" d="m124 20-2 8" />
        <path fill={skin} d="M127 80h24l-1 21-30 5Z" />
        <path fill="var(--art-fabric-dark)" d={seated
          ? 'M119 98l30-3 5 8 44 8q11 2 9 15l-6 65h-12l-4-57-51-8q-22 0-15-28'
          : 'M121 98l29-2q9 12 1 45l5 49h-12l-15-52Z'} />
        <path fill="var(--art-fabric)" d={seated
          ? 'M119 97l31-2 3 10 37 7q11 2 10 12l-4 67h-12l-5-59-46-5q-23-2-14-30'
          : 'M121 98l28-2q3 13-3 32l-3 23-5 40h-12q-5-24-2-41l-6-32q-2-10 3-20'} />
        {!seated && <g>
          <path fill={skin} d="M144 190h12v7h-11Z" />
          <path fill="var(--art-fabric-dark)" d="M144 195h12l4-1q5 5 15 7v5h-31Z" />
          <path stroke="var(--color-surface)" strokeWidth="2" d="M146 204h29" />
        </g>}
        <g transform={seated ? 'translate(58 1)' : ''}>
          <path fill={skin} d="M127 190h11l2 7h-14Z" />
          <path fill="var(--color-primary)" d="M125 195l13 1 6-2q7 6 17 7l1 5h-38Z" />
          <path stroke="var(--color-surface)" strokeWidth="2" d="M124 204h38m-17-8-3 3m7-1-3 3" />
        </g>
        <path fill="var(--art-top)" d="M136 47q12 0 15 13l7 13-5 13-30-1q4-13 1-22t12-16" />
        <path fill="var(--color-primary)" d="m124 79 31 1-2 6-30-1Z" />
        <path stroke={skin} strokeWidth="11" strokeLinecap="round" fill="none"
          d={seated ? 'M136 59l4 34 35 15' : 'M136 59l-2 35 6 32'} />
        <path stroke={skin} strokeWidth="7" strokeLinecap="round"
          d={seated ? 'M174 108l13 2' : 'M140 124l3 12'} />
        <path stroke="var(--art-guide)" strokeDasharray="4 4" d="M102 57h82M95 111h90M136 2v198" />
        {[33, 57, 111].map(y => <circle key={y} cx="136" cy={y} r="4" stroke="var(--color-surface)" strokeWidth="2" fill="var(--art-marker)" />)}
      </g>
    </svg>
  )
}

export default function HomePage() {
  return (
    <>
      <h1>Posture Assessment</h1>
      <p>Choose a posture to assess.</p>
      <div className="choices">
        {['Standing', 'Sitting'].map(mode => (
          <Link key={mode} className="choice" to={'/assessments/' + mode.toLowerCase()}>
            <PostureIllustration seated={mode === 'Sitting'} />
            <h2>{mode} Posture</h2>
            <span className="action">Open assessment
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none">
                <path d="M3 12h17m-7-7 7 7-7 7" />
              </svg>
            </span>
          </Link>
        ))}
      </div>
    </>
  )
}
