export function emailError(value: string) {
  const email = value.trim()
  if (!email) return 'Enter your email address.'
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) return 'Enter a valid email address.'
}

export function passwordError(value: string) {
  if (!value.length) return 'Enter your password.'
}
