/**
 * Merging changes from several devices.
 *
 * Every field has its own timestamp and the newer value wins. The result is the same in any order,
 * so changes to different fields of a record are all kept, even if they were made offline.
 */
import { defaultPrefs, type Log, type Prefs, type Reminder } from './model'

export type RecordType = 'reminder' | 'log' | 'prefs'

export interface Rec {
  id: string
  type: RecordType
  v: Record<string, unknown>
  /** Timestamps of the fields in ms */
  t: Record<string, number>
}

export const PREFS_ID = 'prefs'

/** JSON with sorted keys, to compare values */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** The newer value wins. If the timestamps are equal, the values decide, so every device picks the same one. */
export function merge(a: Rec, b: Rec): Rec {
  const out: Rec = { id: a.id, type: a.type, v: { ...a.v }, t: { ...a.t } }
  for (const [field, at] of Object.entries(b.t)) {
    const mine = out.t[field]
    if (mine === undefined || at > mine || (at === mine && canonical(b.v[field]) > canonical(out.v[field]))) {
      out.v[field] = b.v[field]
      out.t[field] = at
    }
  }
  return out
}

export const sameRec = (a: Rec, b: Rec): boolean => canonical(a.t) === canonical(b.t) && canonical(a.v) === canonical(b.v)

/** Copy with some fields changed at `at`. Other fields keep their timestamp. */
export function write(rec: Rec, fields: Record<string, unknown>, at: number): Rec {
  const out: Rec = { ...rec, v: { ...rec.v }, t: { ...rec.t } }
  for (const [k, v] of Object.entries(fields)) {
    if (k in out.v && canonical(out.v[k]) === canonical(v)) continue
    out.v[k] = v
    out.t[k] = Math.max(at, (out.t[k] ?? 0) + 1)
  }
  return out
}

/** Deleted records are kept without content, so that the deletion can sync */
export function erase(rec: Rec, at: number): Rec {
  const blank: Record<string, unknown> = { deleted: true }
  if (rec.type === 'reminder') Object.assign(blank, { title: '', note: '', tags: [], snooze: null })
  return write(rec, blank, at)
}

const blankReminder = (id: string): Reminder => ({
  id,
  title: '',
  note: '',
  rule: { kind: 'someday', times: [] },
  alert: 'ring',
  tags: [],
  snooze: null,
  paused: false,
  created: 0,
  deleted: false,
})

export const toReminder = (r: Rec): Reminder => ({
  ...blankReminder(r.id),
  ...(r.v as Partial<Reminder>),
  id: r.id,
  since: r.t.rule ?? 0,
})

export const toLog = (r: Rec): Log =>
  ({ rid: '', key: '', day: '1970-01-01', at: 0, kind: 'done', deleted: false, ...r.v, id: r.id }) as Log

export const toPrefs = (r: Rec | undefined): Prefs => ({ ...defaultPrefs, ...(r?.v as Partial<Prefs> | undefined) })

export function create(type: RecordType, id: string, fields: Record<string, unknown>, at: number): Rec {
  return write({ id, type, v: {}, t: {} }, fields, at)
}
