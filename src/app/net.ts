import { isAndroid } from './native'

/** Empty on the website (same origin), the address of the server in the Android app */
export const API: string = isAndroid ? import.meta.env.VITE_API : ''
const TIMEOUT = 20_000

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly wait = 0,
  ) {
    super(code)
  }
}

let token = ''
export const setToken = (t: string): void => {
  token = t
}

/** Throws an ApiError, with the code `offline` if there's no connection */
export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await fetch(`${API}/api${path}`, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: isAndroid ? 'omit' : 'same-origin',
      signal: AbortSignal.timeout(TIMEOUT),
    })
  } catch {
    throw new ApiError('offline', 0)
  }
  let data: unknown
  try {
    data = await res.json()
  } catch {
    throw new ApiError(res.ok ? 'server' : 'offline', res.status)
  }
  if (!res.ok) {
    const { error = 'server', wait = 0 } = data as { error?: string; wait?: number }
    throw new ApiError(error, res.status, wait)
  }
  return data as T
}

export const liveUrl = (ticket: string): string => {
  const base = API || location.origin
  return `${base.replace(/^http/, 'ws')}/api/live?ticket=${ticket}`
}
