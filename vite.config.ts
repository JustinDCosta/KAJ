import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { build, defineConfig, loadEnv, type Plugin } from 'vite'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

/** Pages besides the app */
const SITE = ['index', 'privacy', 'terms', 'delete-account', '404']

/** Collects the licences of all bundled packages */
const licences = (): Plugin => ({
  name: 'kaj-licences',
  apply: 'build',
  generateBundle() {
    const names = new Set(['@capacitor/android'])
    for (const id of this.getModuleIds()) {
      const name = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll('\\', '/'))?.[1]
      if (name) names.add(name)
    }
    const parts = [...names].sort().map((name) => {
      const dir = `node_modules/${name}`
      const { version, license } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as Record<string, string>
      const text = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f))
      return `${name} ${version} (${license})${text ? `\n\n${readFileSync(`${dir}/${text}`, 'utf8').trim()}` : ''}`
    })
    parts.push(readFileSync('android/LICENCES.txt', 'utf8').trim())
    this.emitFile({ type: 'asset', fileName: 'licences.txt', source: `${parts.join(`\n\n\n${'*'.repeat(24)}\n\n\n`)}\n` })
  },
})

/** Builds the service worker at the end, when all file names are known */
function serviceWorker(): Plugin {
  let files: string[] = []
  return {
    name: 'kaj-service-worker',
    apply: 'build',
    // After the bundler has removed unused files
    writeBundle(_, bundle) {
      const needed = new Set<string>()
      const visit = (name: string) => {
        const file = bundle[name]
        if (!file || needed.has(name)) return
        needed.add(name)
        if (file.type !== 'chunk') return
        for (const next of [...file.imports, ...file.dynamicImports, ...(file.viteMetadata?.importedCss ?? [])]) visit(next)
      }
      for (const [name, file] of Object.entries(bundle)) if (file.type === 'chunk' && file.name === 'app') visit(name)
      // Only cache the Latin font files, the others load when needed
      const fonts = Object.keys(bundle).filter((f) => /archivo-latin-wdth/.test(f))
      files = [...needed, ...fonts]
    },
    async closeBundle() {
      const all = [...files.sort().map((f) => `/${f}`), '/icon.svg', '/icon-192.png', '/badge.png', '/app.webmanifest']
      // The service worker doesn't install if a single file is missing
      for (const f of all) if (!existsSync(`dist${f}`)) throw new Error(`The service worker would ask for ${f}, which is not there`)
      await build({
        configFile: false,
        publicDir: false,
        logLevel: 'warn',
        define: {
          FILES: JSON.stringify(all),
          BUILD: JSON.stringify(createHash('sha256').update(all.join()).update(version).digest('hex').slice(0, 10)),
        },
        build: {
          emptyOutDir: false,
          outDir: 'dist',
          rolldownOptions: { input: 'src/sw/sw.ts', output: { format: 'iife', entryFileNames: 'sw.js' } },
        },
      })
    },
  }
}

/**
 * For the Android app. The app is the start page there, and the CSP goes into a meta tag because there's no
 * server that could send headers.
 */
const forAndroid = (api: string): Plugin => ({
  name: 'kaj-for-android',
  transformIndexHtml: (html) => {
    const rules = [
      "default-src 'none'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "style-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      `connect-src 'self' ${api} ${api.replace(/^http/, 'ws')} https://api.pwnedpasswords.com`,
      "base-uri 'none'",
      "form-action 'none'",
    ]
    return html
      .replace(/ *<(link rel="(icon|apple-touch-icon|manifest)"|meta name="robots").*\n/g, '')
      .replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${rules.join('; ')}" />`)
  },
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const page = bundle['app.html']
      if (page) page.fileName = 'index.html'
    },
  },
})

export default defineConfig(({ mode }) => {
  const android = mode === 'android'
  const api = loadEnv(mode, process.cwd()).VITE_API ?? ''
  if (android && !/^https?:\/\/[^/]+$/.test(api)) throw new Error('The app needs to know its server. Set VITE_API in .env, such as https://kaj.example.workers.dev')
  return {
    define: { 'import.meta.env.VITE_VERSION': JSON.stringify(version) },
    plugins: [react(), licences(), android ? forAndroid(api) : serviceWorker()],
    publicDir: android ? false : 'public',
    build: {
      outDir: android ? 'dist-android' : 'dist',
      target: ['chrome119', 'safari17.4', 'firefox128'],
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
      rolldownOptions: {
        input: Object.fromEntries((android ? ['app'] : ['app', ...SITE]).map((name) => [name, resolve(`${name}.html`)])),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      // These folders change a lot and have nothing to do with the web app
      watch: { ignored: ['**/.wrangler/**', '**/android/**', '**/dist-android/**', '**/tests/**'] },
      // The server checks the origin, so keep the host
      proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false, ws: true } },
    },
  }
})
