// Sign-up, login and recovery. Passwords are hashed with Argon2id on the device, only the result is sent.
import { API, api, ApiError, setToken } from './net'
import { isAndroid, kaj } from './native'
import { closeLive, syncNow, wake } from './sync'
import { getState, pending, rememberUser, signIn, signOutLocally } from './store'
import { forgetBrowser } from './ringing'

interface Kdf {
  a: string
  m: number
  t: number
  p: number
}
const KDF: Kdf = { a: 'argon2id', m: 19456, t: 2, p: 1 }

const utf8 = (s: string) => new TextEncoder().encode(s)
export function toBase64Url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fromBase64Url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

async function stretch(password: string, salt: string, kdf: Kdf = KDF): Promise<string> {
  const { argon2id } = await import('hash-wasm')
  const hash = await argon2id({
    // Keyboards can produce different bytes for the same characters
    password: password.normalize('NFKC'),
    salt: fromBase64Url(salt),
    memorySize: kdf.m,
    iterations: kdf.t,
    parallelism: kdf.p,
    hashLength: 32,
    outputType: 'binary',
  })
  return toBase64Url(hash)
}

// Recovery keys

/** Without 0, O, 1, I and L, which are easy to mix up */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

function letters(n: number): string {
  let out = ''
  while (out.length < n) for (const b of random(n)) if (b < 248 && out.length < n) out += ALPHABET[b % 31]
  return out
}
const groups = (s: string) => s.match(/.{1,4}/g)!.join('-')

/** 24 characters, about 119 bits. That's enough without a slow hash. */
export const newRecoveryKey = (): string => groups(letters(24))
/** Random password for people with a password manager */
export const suggestPassword = (): string => groups(letters(16)).toLowerCase()

async function recoveryHash(key: string): Promise<string> {
  const clean = key.toUpperCase().replace(/[^0-9A-Z]/g, '')
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(`kaj-recovery:${clean}`))))
}

// Passwords

export const MIN_PASSWORD = 10

/**
 * Number of known leaks with this password, 0 if the service can't be reached.
 * Only the first five characters of the hash are sent.
 */
export async function timesLeaked(password: string): Promise<number> {
  try {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', utf8(password)))
    const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
    const res = await fetch(`https://api.pwnedpasswords.com/range/${hex.slice(0, 5)}`, {
      headers: { 'Add-Padding': 'true' },
      signal: AbortSignal.timeout(4000),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    const line = (await res.text()).split('\n').find((l) => l.startsWith(hex.slice(5)))
    return line ? Number(line.split(':')[1]) : 0
  } catch {
    return 0
  }
}

/** What's wrong with a password, or null */
export async function passwordProblem(password: string, email: string): Promise<string | null> {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  const name = email.split('@')[0]!.toLowerCase()
  if (name.length > 3 && password.toLowerCase().includes(name)) return 'Leave your email name out of it.'
  if (new Set(password).size < 5) return 'Use more different characters.'
  const leaks = await timesLeaked(password)
  if (leaks) return `This password is in ${leaks.toLocaleString('en')} known leaks. Pick another one.`
  return null
}

// Sessions

function device() {
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const system = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : ''
  const model = /Android [^;)]+; ([^;)]+?)(?: Build|;|\))/.exec(ua)?.[1]
  return {
    kind: isAndroid ? ('android' as const) : ('web' as const),
    label: (isAndroid ? model || 'Android phone' : system ? `${browser} on ${system}` : browser).slice(0, 60),
  }
}

interface Session {
  email: string
  token?: string
}

const signedIn: (() => void)[] = []
export const onSignedIn = (fn: () => void): void => void signedIn.push(fn)

async function begin(s: Session): Promise<void> {
  const token = s.token ?? ''
  setToken(token)
  await signIn({ email: s.email })
  rememberUser(true)
  if (isAndroid) {
    await kaj.setAccount({ token, email: s.email, api: API })
    void keepForNextPhone()
  }
  wake()
  for (const fn of signedIn) fn()
}

/** Returns the recovery key */
export async function signUp(email: string, password: string): Promise<string> {
  const salt = toBase64Url(random(16))
  const recovery = newRecoveryKey()
  const s = await api<Session>('/auth/signup', {
    email,
    salt,
    key: await stretch(password, salt),
    recovery: await recoveryHash(recovery),
    device: device(),
  })
  await begin(s)
  return recovery
}

export async function logIn(email: string, password: string): Promise<void> {
  const { salt, kdf } = await api<{ salt: string; kdf: Kdf }>('/auth/begin', { email })
  await begin(await api<Session>('/auth/login', { email, key: await stretch(password, salt, kdf), device: device() }))
}

/** Sets a new password and returns the next recovery key */
export async function recover(email: string, recoveryKey: string, password: string): Promise<string> {
  const salt = toBase64Url(random(16))
  const next = newRecoveryKey()
  const s = await api<Session>('/auth/recover', {
    email,
    recovery: await recoveryHash(recoveryKey),
    salt,
    key: await stretch(password, salt),
    nextRecovery: await recoveryHash(next),
    device: device(),
  })
  await begin(s)
  return next
}

/** Hash of the current password, for changes that ask for it again */
async function proof(password: string): Promise<string> {
  const email = getState().account?.email ?? ''
  const { salt, kdf } = await api<{ salt: string; kdf: Kdf }>('/auth/begin', { email })
  return stretch(password, salt, kdf)
}

export async function changePassword(current: string, next: string): Promise<void> {
  const salt = toBase64Url(random(16))
  await api('/auth/password', { key: await proof(current), salt, next: await stretch(next, salt) })
}

export async function renewRecoveryKey(password: string): Promise<string> {
  const next = newRecoveryKey()
  await api('/auth/recovery', { key: await proof(password), recovery: await recoveryHash(next) })
  return next
}

async function leave(): Promise<void> {
  closeLive()
  setToken('')
  if (isAndroid) {
    localStorage.removeItem('kaj.restore')
    await kaj.restoreClear().catch(() => undefined)
    await kaj.setAccount({ token: '', email: '', api: '' })
  }
  await signOutLocally()
}

/** Returns false if there are changes that couldn't be sent. `anyway` logs out regardless. */
export async function logOut(anyway = false): Promise<boolean> {
  // Send what's left, then end the session on the server if it can be reached
  await syncNow()
  if (pending(1).length && !anyway) return false
  await forgetBrowser()
  await api('/auth/logout', {}).catch(() => undefined)
  await leave()
  return true
}

export async function deleteAccount(password: string): Promise<void> {
  await api('/auth/delete-account', { key: await proof(password) })
  await leave()
}

export interface SessionInfo {
  id: string
  kind: 'web' | 'android'
  label: string
  created: number
  seen: number
  current: boolean
}
export const sessions = () => api<{ sessions: SessionInfo[] }>('/auth/sessions').then((r) => r.sessions)
export const endSession = (id: string) => api(`/auth/sessions/${id}/end`, {})

// Moving to a new phone

/** Stores a key that Android moves to the next phone */
export async function keepForNextPhone(): Promise<void> {
  if (!isAndroid) return
  try {
    const { id, options } = await api<{ id: string; options: object }>('/restore/options', {})
    const { response } = await kaj.restoreCreate({ options: JSON.stringify(options) })
    await api('/restore/register', { id, response: JSON.parse(response) as unknown })
    localStorage.setItem('kaj.restore', '1')
  } catch {
    // Not available on old phones or without Play services. People can still log in by hand.
  }
}

/** Logs in with the key from the old phone */
export async function restoreSession(): Promise<boolean> {
  if (!isAndroid) return false
  try {
    const { id, options } = await api<{ id: string; options: object }>('/restore/challenge', {})
    const { response } = await kaj.restoreGet({ options: JSON.stringify(options) })
    await begin(await api<Session>('/restore/login', { id, response: JSON.parse(response) as unknown, device: device() }))
    return true
  } catch {
    return false
  }
}

// Error messages

export function explain(e: unknown): string {
  const code = e instanceof ApiError ? e.code : 'server'
  switch (code) {
    case 'offline':
      return 'KAJ could not reach the server. Check your connection and try again.'
    case 'no-match':
      return 'That does not match an account.'
    case 'email-taken':
      return 'There is already an account with this email. Log in instead.'
    case 'slow-down': {
      const min = Math.ceil((e as ApiError).wait / 60)
      return `Too many tries. Wait ${min === 1 ? 'a minute' : `${min} minutes`}.`
    }
    case 'bad-request':
      return 'Check the email address.'
    case 'signed-out':
      return 'This device was signed out. Log in again.'
    default:
      return 'Something broke on our side. Try again in a minute.'
  }
}
