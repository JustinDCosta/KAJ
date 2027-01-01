/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Server address baked into the Android app, e.g. https://kaj.example.workers.dev */
  readonly VITE_API: string
  readonly VITE_VERSION: string
  readonly VITE_CONTACT: string
}
