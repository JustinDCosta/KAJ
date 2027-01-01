import type { Space } from './space'

export interface Env {
  ASSETS: Fetcher
  DB: D1Database
  SPACE: DurableObjectNamespace<Space>
  /** Key for all HMACs */
  PEPPER: string
  /** Private VAPID key as JWK */
  VAPID_KEY: string
  /** mailto: or https: address for the push services */
  VAPID_CONTACT: string
  RP_ID: string
  ANDROID_KEYS: string
}

declare global {
  namespace Cloudflare {
    interface Env {
      ASSETS: Fetcher
      DB: D1Database
      SPACE: DurableObjectNamespace<Space>
      PEPPER: string
      VAPID_KEY: string
      VAPID_CONTACT: string
      RP_ID: string
      ANDROID_KEYS: string
    }
  }
}
