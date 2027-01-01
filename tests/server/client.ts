// Test client
import { exports } from 'cloudflare:workers'
import { randomToken } from '../../server/crypto'
import type { Rec } from '../../src/core/record'
import type { SyncResult } from '../../server/space'

export const HOST = 'https://kaj.test'
let people = 0
let addresses = 0
export const someone = () => `person${++people}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, 'x')}@example.com`
export const secret = () => randomToken(32)
export const salt = () => randomToken(16)

export class Device {
  cookie = ''
  token = ''
  cursor = 0
  /** Every client has its own address, because the limits count per address */
  readonly address = `192.0.2.${++addresses}`
  constructor(readonly kind: 'web' | 'android' = 'web') {}

  async call(path: string, body?: unknown, init: { method?: string; headers?: Record<string, string> } = {}): Promise<Response> {
    const headers: Record<string, string> = { 'CF-Connecting-IP': this.address, ...init.headers }
    if (this.kind === 'web') headers.Origin ??= HOST
    else headers.Origin ??= 'https://localhost'
    if (this.cookie) headers.Cookie = this.cookie
    if (this.token) headers.Authorization = `Bearer ${this.token}`
    if (body !== undefined) headers['Content-Type'] ??= 'application/json'
    const res = await (exports as unknown as { default: Fetcher }).default.fetch(`${HOST}/api${path}`, {
      method: init.method ?? (body === undefined ? 'GET' : 'POST'),
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const set = res.headers.get('Set-Cookie')
    if (set) this.cookie = /^[^=]+=;/.test(set) ? '' : set.split(';')[0]!
    return res
  }

  async json<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T & { status: number }> {
    const res = await this.call(path, body)
    return { ...((await res.json()) as T), status: res.status }
  }

  get device() {
    return { kind: this.kind, label: `${this.kind} test` }
  }

  async signUp(email: string, key = secret(), recovery = secret()) {
    const out = await this.json<{ token?: string }>('/auth/signup', { email, salt: salt(), key, recovery, device: this.device })
    this.token = out.token ?? ''
    return { ...out, key, recovery }
  }

  async logIn(email: string, key: string) {
    const out = await this.json<{ token?: string; error?: string }>('/auth/login', { email, key, device: this.device })
    this.token = out.token ?? ''
    return out
  }

  async sync(changes: Rec[] = []): Promise<SyncResult> {
    const out = await this.json<SyncResult>('/sync', { cursor: this.cursor, changes, client: this.kind })
    if (out.status !== 200) throw new Error(JSON.stringify(out))
    this.cursor = out.cursor
    return out
  }
}
