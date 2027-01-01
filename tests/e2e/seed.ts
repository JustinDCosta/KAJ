// Writes example data directly into the browser's database
import type { Page } from 'playwright'

/** 2027-01-01 is a Friday. Dates are relative to the time of the test. */
export interface Seed {
  title: string
  rule: Record<string, unknown>
  alert?: string
  tags?: string[]
  note?: string
  paused?: boolean
  /** Days ago, with the key of the occurrence */
  done?: { key: string; day: string; at: number }[]
  created?: number
}

export async function seed(page: Page, base: string, items: Seed[], prefs: Record<string, unknown> = {}): Promise<void> {
  await page.goto(`${base}/app`)
  await fill(page, items, prefs)
}

/** Saves the data and reloads the app */
export async function fill(page: Page, items: Seed[], prefs: Record<string, unknown> = {}): Promise<void> {
  await page.waitForSelector('.home')
  await page.evaluate(
    async ([items, prefs]) => {
      const d = await new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open('kaj')
        r.onsuccess = () => ok(r.result)
        r.onerror = () => no(r.error)
      })
      const tx = d.transaction(['rec', 'meta'], 'readwrite')
      const rec = tx.objectStore('rec')
      const put = (type: string, id: string, v: Record<string, unknown>, at: number) =>
        rec.put({ id, type, v, t: Object.fromEntries(Object.keys(v).map((k) => [k, at])) })
      items.forEach((s, i) => {
        const id = `seed${i}`
        const at = s.created ?? Date.now() - 40 * 86_400_000 + i
        put(
          'reminder',
          id,
          { title: s.title, note: s.note ?? '', rule: s.rule, alert: s.alert ?? 'ring', tags: s.tags ?? [], snooze: null, paused: s.paused ?? false, created: at, deleted: false },
          at,
        )
        for (const l of s.done ?? []) put('log', `${id}.${l.key}${'count' in s.rule ? `.${l.day}` : ''}`, { rid: id, key: l.key, day: l.day, at: l.at, kind: 'done', deleted: false }, l.at)
      })
      if (Object.keys(prefs).length) put('prefs', 'prefs', prefs, Date.now())
      tx.objectStore('meta').put(true, 'guest')
      await new Promise((ok) => (tx.oncomplete = ok))
      d.close()
      localStorage.setItem('kaj.in', '1')
      localStorage.setItem('kaj.mute', '1')
      if (prefs.theme) localStorage.setItem('kaj.theme', String(prefs.theme))
    },
    [items, prefs] as const,
  )
  await page.reload()
  await page.waitForSelector('.dock')
}
