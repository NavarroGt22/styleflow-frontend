import { apiUrl } from '@/lib/config'
import { clearSession, getSessionToken, isAdminSessionExpired, redirectToAdminLogin } from './auth'
import { detectBillingLock } from './admin/billing-lock'

const LOCALHOST_DEV_TOKEN = 'localhost-dev-token'

export async function authFetch(path: string, options: RequestInit = {}): Promise<Response> {
  if (typeof window !== 'undefined' && isAdminSessionExpired()) {
    redirectToAdminLogin(`${window.location.pathname}${window.location.search}`, 'session_expired')
    return new Response(null, { status: 401 })
  }

  const token = getSessionToken()
  const isLocalhostDevSession = token === LOCALHOST_DEV_TOKEN
  const headers = new Headers(options.headers ?? {})

  if (token && !isLocalhostDevSession) headers.set('Authorization', `Bearer ${token}`)
  if (options.body && !headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(apiUrl(path), { ...options, headers })

  if (typeof window !== 'undefined') await detectBillingLock(response)

  if (response.status === 401 && typeof window !== 'undefined' && !isLocalhostDevSession) {
    clearSession()
    const next = encodeURIComponent(`${window.location.pathname}${window.location.search}`)
    window.location.href = `/login?next=${next}`
  }

  return response
}
