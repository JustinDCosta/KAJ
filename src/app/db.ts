// Local database (IndexedDB)
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Rec } from '../core/record'
import type { Act } from './acts'

/** Push registration of this browser, kept up to date by the service worker */
export interface Reach {
  /** Public key of the server */
  key: string
  h12: boolean
  tz: string
  at: number
}

interface Schema extends DBSchema {
  rec: { key: string; value: Rec }
  /** Records that aren't synced yet */
  dirty: { key: string; value: 1 }
  meta: { key: string; value: unknown }
  /** Actions the service worker couldn't send */
  acts: { key: number; value: Act }
}

let opening: Promise<IDBPDatabase<Schema>> | null = null

export function db(): Promise<IDBPDatabase<Schema>> {
  opening ??= openDB<Schema>('kaj', 1, {
    upgrade(d) {
      d.createObjectStore('rec', { keyPath: 'id' })
      d.createObjectStore('dirty')
      d.createObjectStore('meta')
      d.createObjectStore('acts', { autoIncrement: true })
    },
    // Let a newer version upgrade the database
    blocking(_old, _new, e) {
      ;(e.target as IDBDatabase).close()
      opening = null
    },
    terminated() {
      opening = null
    },
  })
  return opening
}
