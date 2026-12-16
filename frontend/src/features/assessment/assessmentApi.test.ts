import { afterEach, expect, it, vi } from 'vitest'
import { checkStandingAccess } from './assessmentApi'

const origin = 'https://physio.example'
const path = '/api/standing-access'

afterEach(() => vi.unstubAllGlobals())

it('makes a read-only same-origin request with the caller’s abort signal', async () => {
  const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', request)
  const { signal } = new AbortController()

  await expect(checkStandingAccess(path, origin, signal)).resolves.toBe('ready')
  expect(request).toHaveBeenCalledExactlyOnceWith(new URL(path, origin), {
    method: 'GET',
    mode: 'same-origin',
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    signal,
  })
})

it.each([
  [401, 'sign-in-required'],
  [403, 'forbidden'],
  [200, 'unavailable'],
  [404, 'unavailable'],
  [503, 'unavailable'],
] as const)('maps HTTP %i to %s', async (status, access) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })))

  await expect(checkStandingAccess(path, origin, new AbortController().signal)).resolves.toBe(access)
})

it.each([
  'https://other.example/access',
  '//other.example/access',
  '/\t/other.example/access',
  '/\\other.example/access',
  '/api/standing-access?patient=example',
  '/api/standing-access#fragment',
])('rejects invalid access paths without a request (%j)', async invalid => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)

  await expect(checkStandingAccess(invalid, origin, new AbortController().signal)).resolves.toBe('unavailable')
  expect(request).not.toHaveBeenCalled()
})

it('reports a network or redirect failure as unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

  await expect(checkStandingAccess(path, origin, new AbortController().signal)).resolves.toBe('unavailable')
})
