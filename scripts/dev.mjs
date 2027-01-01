// Starts the server and the web app
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const shell = process.platform === 'win32'
if (!existsSync('.dev.vars')) spawnSync('node', ['scripts/setup.mjs'], { stdio: 'inherit' })
spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'kaj', '--local'], { stdio: 'inherit', shell })

const jobs = [
  spawn('npx', ['wrangler', 'dev', '--port', '8787', '--ip', '127.0.0.1'], { stdio: 'inherit', shell }),
  spawn('npx', ['vite'], { stdio: 'inherit', shell }),
]
const stop = () => jobs.forEach((j) => j.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
jobs.forEach((j) => j.on('exit', stop))
