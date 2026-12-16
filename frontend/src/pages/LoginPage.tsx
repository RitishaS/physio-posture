import { useRef, useState, type FormEvent } from 'react'
import Brand from '../components/branding/Brand'
import { emailError, passwordError } from '../features/auth/loginValidation'
import { clinicalApi, ClinicalError } from '../features/auth/clinicalApi'
import './LoginPage.css'

export default function LoginPage({ onClinicianSignIn }: { onClinicianSignIn?: () => void }) {
  const email = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const [emailMessage, setEmailMessage] = useState<string>()
  const [passwordMessage, setPasswordMessage] = useState<string>()
  const [visible, setVisible] = useState(false)
  const [checked, setChecked] = useState(false)
  const [pending, setPending] = useState(false)
  const [serviceMessage, setServiceMessage] = useState('')

  async function validate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const first = emailError(email.current!.value)
    const second = passwordError(password.current!.value)
    setEmailMessage(first)
    setPasswordMessage(second)
    setChecked(!first && !second)
    if (first) email.current?.focus()
    else if (second) password.current?.focus()
    else if (onClinicianSignIn) {
      setPending(true)
      setServiceMessage('')
      try {
        await clinicalApi.login(email.current!.value.trim(), password.current!.value)
        if (password.current) {
          password.current.value = ''
          onClinicianSignIn()
        }
      } catch (error) {
        setServiceMessage(error instanceof ClinicalError && error.status === 401
          ? 'Email or password is incorrect.'
          : error instanceof ClinicalError && error.status === 429
            ? 'Too many attempts. Try again shortly.'
            : 'Sign-in is unavailable. Try again.')
      } finally {
        setPending(false)
      }
    }
  }

  return (
    <main className="login" id="main" tabIndex={-1}>
      <Brand />
      <div className="login-panel">
        {/* No field names or HTTP method. Native submission outside a dialog is inert. */}
        <form method="dialog" noValidate autoComplete="off" onSubmit={validate}
          aria-labelledby="welcome" aria-describedby="login-note" onInput={() => setChecked(false)}>
          <h1 id="welcome">Welcome back</h1>
          <p>Sign in to your physiotherapy workspace.</p>
          <div className="login-field">
            <label htmlFor="email">Email address</label>
            <input id="email" type="email" ref={email} required autoComplete="off"
              placeholder="Enter your email address" spellCheck={false}
              aria-invalid={!!emailMessage} aria-describedby={emailMessage ? 'email-error' : undefined}
              onBlur={e => setEmailMessage(emailError(e.currentTarget.value))}
              onChange={e => { if (emailMessage) setEmailMessage(emailError(e.currentTarget.value)) }} />
            <p className="field-error" id="email-error" aria-live="polite">{emailMessage}</p>
          </div>
          <div className="login-field">
            <label htmlFor="password">Password</label>
            <div className="password-control">
              <input id="password" type={visible ? 'text' : 'password'} ref={password} required
                autoComplete="off" spellCheck={false} autoCapitalize="none" autoCorrect="off"
                placeholder="Enter your password" aria-invalid={!!passwordMessage}
                aria-describedby={passwordMessage ? 'password-error' : undefined}
                onBlur={e => setPasswordMessage(passwordError(e.currentTarget.value))}
                onChange={e => { if (passwordMessage) setPasswordMessage(passwordError(e.currentTarget.value)) }} />
              <button type="button" aria-label={visible ? 'Hide password' : 'Show password'}
                aria-controls="password" onClick={() => setVisible(value => !value)}>
                <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
                  <circle cx="12" cy="12" r="3" />
                  {visible && <path d="M3 3l18 18" />}
                </svg>
              </button>
            </div>
            <p className="field-error" id="password-error" aria-live="polite">{passwordMessage}</p>
          </div>
          <button className="sign-in" type="submit" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
          <p id="login-note" role="status">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="12" r="9" /><path d="M12 11v6m0-10v2" />
            </svg>
            {onClinicianSignIn ? <span>{serviceMessage || 'Use your provisioned clinician account.'}</span>
              : <span>Authentication is not connected yet. {checked
              ? 'No sign-in request was sent.'
              : 'Please use test details only.'}</span>}
          </p>
        </form>
      </div>
    </main>
  )
}
