export type StandingAccess = 'ready' | 'sign-in-required' | 'forbidden' | 'unavailable'

const accessByStatus: Partial<Record<number, StandingAccess>> = {
  204: 'ready',
  401: 'sign-in-required',
  403: 'forbidden',
}

export async function checkStandingAccess(path: string, origin: string, signal: AbortSignal): Promise<StandingAccess> {
  if (!path.startsWith('/') || path.startsWith('//') || /[\\?#]/.test(path)) return 'unavailable'

  try {
    const url = new URL(path, origin)
    if (url.origin !== origin) return 'unavailable'

    const response = await fetch(url, {
      method: 'GET',
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      signal,
    })
    return accessByStatus[response.status] ?? 'unavailable'
  } catch {
    return 'unavailable'
  }
}
