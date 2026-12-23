import { useRef, useState, type FormEvent } from 'react'
import { emailError, passwordError } from '../features/auth/loginValidation'
import { clinicalApi, ClinicalError } from '../features/auth/clinicalApi'
import './LoginPage.css'

export default function LoginPage({ onClinicianSignIn }: { onClinicianSignIn: () => void }) {
  const email = useRef<HTMLInputElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const [emailMessage, setEmailMessage] = useState<string>()
  const [passwordMessage, setPasswordMessage] = useState<string>()
  const [pending, setPending] = useState(false)
  const [serviceMessage, setServiceMessage] = useState('')

  async function validate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const first = emailError(email.current!.value)
    const second = passwordError(password.current!.value)
    setEmailMessage(first)
    setPasswordMessage(second)
    if (first) email.current?.focus()
    else if (second) password.current?.focus()
    else {
      setPending(true)
      setServiceMessage('')
      try {
        await clinicalApi.login(email.current!.value.trim(), password.current!.value)
        if (password.current) {
          password.current.value = ''
          onClinicianSignIn()
        }
      } catch (error) {
        let message = 'Sign-in is unavailable. Try again.'
        if (error instanceof ClinicalError) {
          if (error.status === 401) message = 'Email or password is incorrect.'
          if (error.status === 429) message = 'Too many attempts. Try again shortly.'
          if (error.signInRestriction === 'https') message = 'Open the clinic’s HTTPS address to sign in.'
          if (error.signInRestriction === 'origin') message = 'Open sign-in from the same address as the clinic.'
        }
        setServiceMessage(message)
      } finally {
        setPending(false)
      }
    }
  }

  return (
    <main className="login" id="main" tabIndex={-1}>
      <div className="login-panel">
        {/* No field names or HTTP method. Native submission outside a dialog is inert. */}
        <form method="dialog" noValidate autoComplete="off" onSubmit={validate} aria-label="Sign in">
          <div className="login-field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" ref={email} required autoComplete="off"
              placeholder="Enter your email address" spellCheck={false}
              aria-invalid={!!emailMessage} aria-describedby={emailMessage ? 'email-error' : undefined}
              onBlur={e => setEmailMessage(emailError(e.currentTarget.value))}
              onChange={e => { if (emailMessage) setEmailMessage(emailError(e.currentTarget.value)) }} />
            <p className="field-error" id="email-error" aria-live="polite">{emailMessage}</p>
          </div>
          <div className="login-field">
            <label htmlFor="password">Password</label>
            <input id="password" type="password" ref={password} required
              autoComplete="off" spellCheck={false} autoCapitalize="none" autoCorrect="off"
              placeholder="Enter your password" aria-invalid={!!passwordMessage}
              aria-describedby={passwordMessage ? 'password-error' : undefined}
              onBlur={e => setPasswordMessage(passwordError(e.currentTarget.value))}
              onChange={e => { if (passwordMessage) setPasswordMessage(passwordError(e.currentTarget.value)) }} />
            <p className="field-error" id="password-error" aria-live="polite">{passwordMessage}</p>
          </div>
          <button className="sign-in" type="submit" disabled={pending}>{pending ? 'Signing in…' : 'Sign In'}</button>
          <p className="field-error" role="status">{serviceMessage}</p>
        </form>
      </div>
    </main>
  )
}
