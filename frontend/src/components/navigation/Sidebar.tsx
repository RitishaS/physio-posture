import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router'
import Brand from '../branding/Brand'
import './Sidebar.css'

const items = [
  { label: 'Dashboard', to: '/', icon: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z' },
  { label: 'Patients', to: '/patients', icon: 'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 4q6 4 0 8m2 3q3 1 3 6' },
  { label: 'Assessments', to: '/assessments', icon: 'M9 5H5v16h14V5h-4M9 3h6v4H9zM8 13l3 3 5-6' },
  { label: 'History', to: '/history', icon: 'M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v6l4 2' },
  { label: 'Reports', to: '/reports', icon: 'M5 3h9l5 5v13H5zM14 3v5h5M9 12h6m-6 4h4' },
]

export default function Sidebar() {
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()
  const posturePage = /^\/assessments\/(standing|sitting)\/?$/i.test(pathname)
  useEffect(() => setExpanded(false), [pathname])

  function closeMenu() {
    setExpanded(false)
    toggle.current?.focus()
  }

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
            <NavLink key={label} to={to} end={to === '/' || (to === '/assessments' && !posturePage)} onClick={() => {
              if (expanded) closeMenu()
            }}>{content}</NavLink>
          ) : (
            <span key={label} className="nav-unavailable">{content}<small>Soon</small></span>
          )
        })}
      </nav>
    </header>
  )
}
