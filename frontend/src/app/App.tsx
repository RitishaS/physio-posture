import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import AppRoutes from './routes'

export default function App() {
  const { pathname } = useLocation()
  const previousPath = useRef(pathname)
  useEffect(() => {
    const main = document.getElementById('main')
    document.title = (main?.querySelector('h1')?.textContent ?? 'Posture assessment') + ' | Physio AI'
    if (previousPath.current !== pathname) main?.focus()
    previousPath.current = pathname
  }, [pathname])
  return <AppRoutes />
}
