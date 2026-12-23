import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import Brand from '../branding/Brand'
import { clinicalApi, ClinicalError } from '../../features/auth/clinicalApi'
import './Sidebar.css'

const items = [
  { label: 'Dashboard', to: '/', icon: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z' },
  { label: 'Patients', to: '/patients', icon: 'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 4q6 4 0 8m2 3q3 1 3 6' },
  { label: 'History', to: '/history', icon: 'M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v6l4 2' },
  { label: 'Reports', to: '/reports', icon: 'M5 3h9l5 5v13H5zM14 3v5h5M9 12h6m-6 4h4' },
]

export default function Sidebar() {
  const [expanded, setExpanded] = useState(false)
  const [profile, setProfile] = useState<{
    email?: string
    displayName?: string | null
    csrf?: string
    error?: boolean
    loading: boolean
    signingOut?: boolean
  }>({ loading: true })
  const toggle = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  useEffect(() => setExpanded(false), [pathname])

  useEffect(() => {
    const request = new AbortController()
    void clinicalApi.session(request.signal).then(session => {
      if (!request.signal.aborted) setProfile({
        email: session.email, displayName: session.display_name, csrf: session.csrf_token, loading: false,
      })
    }).catch(error => {
      if (!request.signal.aborted) setProfile({
        loading: false,
        error: !(error instanceof ClinicalError && (error.status === 401 || error.status === 403)),
      })
    })
    return () => request.abort()
  }, [])

  function closeMenu() {
    setExpanded(false)
    toggle.current?.focus()
  }

  async function signOut() {
    if (!profile.csrf || profile.signingOut) return
    setProfile(current => ({ ...current, signingOut: true, error: false }))
    try {
      await clinicalApi.logout(profile.csrf)
      setProfile({ loading: false })
      navigate('/login', { replace: true })
    } catch (error) {
      if (error instanceof ClinicalError && error.status === 401) {
        setProfile({ loading: false })
        navigate('/login', { replace: true })
      } else {
        setProfile(current => ({ ...current, signingOut: false, error: true }))
      }
    }
  }

  const displayName = profile.displayName || profile.email?.split('@')[0]
  const signOutLabel = profile.signingOut ? 'Signing out…' : 'Sign Out'

  return (
    <header className="sidebar" onKeyDown={event => {
      if (expanded && event.key === 'Escape') closeMenu()
    }}>
      <Brand />
      <button className="menu-toggle" ref={toggle} type="button" aria-controls="main-links"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        Menu
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth="2">
          <path d={expanded ? 'M5 5l14 14M19 5 5 19' : 'M3 6h18M3 12h18M3 18h18'} />
        </svg>
      </button>
      <nav id="main-links" aria-label="Main">
        {items.map(({ label, to, icon }) => {
          const content = <>
            <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d={icon} />
            </svg>
            {label}
          </>
          return to ? (
            <NavLink key={label} to={to} end={to === '/'} onClick={() => {
              if (expanded) closeMenu()
            }}>{content}</NavLink>
          ) : (
            <span key={label} className="nav-unavailable">{content}<small>Soon</small></span>
          )
        })}
      </nav>
      <section className="sidebar-profile" aria-label="Physiotherapist profile">
        <div className="sidebar-profile-card">
          <div className="sidebar-profile-identity">
            <span className="sidebar-profile-avatar" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="3.5" />
                <path d="M5 20v-1a7 7 0 0 1 14 0v1" />
              </svg>
            </span>
            <div className="sidebar-profile-copy">
              {profile.email ? <>
                <p className="sidebar-profile-name" title={displayName}>{displayName}</p>
                <p className="sidebar-profile-email" title={profile.email}>{profile.email}</p>
              </> : <h2 title="Physiotherapist Profile">Physiotherapist Profile</h2>}
            </div>
          </div>
          {profile.loading ? <p className="sidebar-profile-message" role="status">Checking sign-in…</p> :
            profile.email ? <>
              <button type="button" className="sidebar-profile-action" disabled={profile.signingOut}
                title={signOutLabel} onClick={() => void signOut()}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10 5H5v14h5m-1-7h11m-4-4 4 4-4 4" />
                </svg>
                <span className="sidebar-profile-action-label">{signOutLabel}</span>
              </button>
              {profile.error && <p className="sidebar-profile-message" role="alert">Sign-out failed. Try again.</p>}
            </> : <>
              {profile.error && <p className="sidebar-profile-message" role="alert">Profile details could not be loaded.</p>}
              <Link className="sidebar-profile-action" to="/login">Sign In</Link>
            </>}
        </div>
      </section>
    </header>
  )
}
