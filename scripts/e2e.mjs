/**
 * Runs the browser tests against the built site, with its own server and an empty database.
 *
 *   npm run test:e2e
 *   npm run test:e2e -- account     only files with "account" in the name
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 8799
const url = `http://localhost:${PORT}`
const node = (file, args, options = {}) => spawnSync(process.execPath, [`node_modules/${file}`, ...args], { stdio: 'inherit', ...options }).status ?? 1
const wrangler = 'wrangler/bin/wrangler.js'

if (!existsSync('.dev.vars')) spawnSync(process.execPath, ['scripts/setup.mjs'], { stdio: 'inherit' })
if (node('vite/bin/vite.js', ['build', '--logLevel', 'warn'])) process.exit(1)

const state = mkdtempSync(join(tmpdir(), 'kaj-e2e-'))
if (node(wrangler, ['d1', 'migrations', 'apply', 'kaj', '--local', '--persist-to', state], { stdio: 'ignore' })) process.exit(1)
const server = spawn(
  process.execPath,
  [`node_modules/${wrangler}`, 'dev', '--port', String(PORT), '--inspector-port', '0', '--ip', '127.0.0.1', '--persist-to', state, '--show-interactive-dev-session=false'],
  { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' },
)
let log = ''
for (const from of [server.stdout, server.stderr]) from.on('data', (d) => (log += d))

const stop = () => {
  // Wrangler starts a child process that has to be stopped too
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' })
  else process.kill(-server.pid)
  rmSync(state, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

let up = false
for (let i = 0; i < 120 && !up && server.exitCode === null; i++) {
  await new Promise((r) => setTimeout(r, 250))
  up = await fetch(url).then((r) => r.ok, () => false)
}
if (!up) console.error(`The server did not start.\n${log}`)
const status = up ? node('vitest/vitest.mjs', ['run', '--config', 'vitest.e2e.config.ts', ...process.argv.slice(2)], { env: { ...process.env, KAJ_URL: url } }) : 1
stop()
process.exit(status)
