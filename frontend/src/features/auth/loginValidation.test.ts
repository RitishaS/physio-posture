import { expect, it } from 'vitest'
import { emailError, passwordError } from './loginValidation'

it.each(['', '  '])('requires an email for %j', value => {
  expect(emailError(value)).toBe('Enter your email address.')
})

it.each(['demo', '@example.test', 'demo@', 'demo@.test', 'a b@example.test'])(
  'rejects incomplete or malformed email %j', value => {
    expect(emailError(value)).toBe('Enter a valid email address.')
  },
)

it('accepts a corrected email with surrounding spaces', () => {
  expect(emailError('  demo@example.test  ')).toBeUndefined()
})

it('requires a password without changing its contents or imposing a policy', () => {
  expect(passwordError('')).toBe('Enter your password.')
  expect(passwordError(' ')).toBeUndefined()
  expect(passwordError('x')).toBeUndefined()
})
