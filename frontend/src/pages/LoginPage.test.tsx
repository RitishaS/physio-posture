import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import LoginPage from './LoginPage'

const html = renderToStaticMarkup(<LoginPage />)

it('labels both required fields and starts with a concealed password', () => {
  for (const id of ['email', 'password']) {
    expect(html).toContain('<label for="' + id + '">')
    expect(html).toMatch(new RegExp('<input id="' + id + '" type="' + id + '"[^>]*required'))
  }
  expect(html).toContain('type="button" aria-label="Show password"')
  expect(html).not.toContain('aria-invalid="true"')
})

it('announces the demo limitation without offering other account flows', () => {
  expect(html).toContain('role="status"')
  expect(html).toContain('Authentication is not connected yet.')
  expect(html).toContain('Please use test details only.')
  expect(html).not.toMatch(/register|patient login|sign up|forgot password/i)
})

it('keeps native form submission local with no serializable fields', () => {
  expect(html).toContain('method="dialog"')
  expect(html).toContain('type="submit">Sign in')
  expect(html).not.toMatch(/ (name|action|formAction)=/i)
})
