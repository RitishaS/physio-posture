import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import LoginPage from './LoginPage'

const html = renderToStaticMarkup(<LoginPage onClinicianSignIn={() => {}} />)

it('labels both required fields and starts with a concealed password', () => {
  for (const id of ['email', 'password']) {
    expect(html).toContain('<label for="' + id + '">')
    expect(html).toMatch(new RegExp('<input id="' + id + '" type="' + id + '"[^>]*required'))
  }
  expect(html).not.toContain('aria-invalid="true"')
})

it('renders only the sign-in controls and keeps feedback available to assistive technology', () => {
  expect(html).toContain('role="status"')
  expect(html.match(/<input\b/g)).toHaveLength(2)
  expect(html.match(/<button\b/g)).toHaveLength(1)
  expect(html).not.toContain('<a ')
  expect(html).not.toMatch(/register|patient login|sign up|forgot password/i)
})

it('keeps native form submission local with no serializable fields', () => {
  expect(html).toContain('method="dialog"')
  expect(html).toContain('type="submit">Sign In')
  expect(html).not.toMatch(/ (name|action|formAction)=/i)
})
