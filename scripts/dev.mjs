// Starts the server and the web app
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'

const wrangler = 'node_modules/wrangler/bin/wrangler.js'

if (!existsSync('.dev.vars')) spawnSync(process.execPath, ['scripts/setup.mjs'], { stdio: 'inherit' })
// Wrangler doesn't start without this folder. It's empty until the first build.
mkdirSync('dist', { recursive: true })
spawnSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'kaj', '--local'], { stdio: 'inherit' })

const jobs = [[wrangler, 'dev', '--port', '8787', '--ip', '127.0.0.1'], ['node_modules/vite/bin/vite.js']].map((args) =>
  spawn(process.execPath, args, { stdio: 'inherit' }),
)
const stop = () => {
  for (const job of jobs) {
    if (job.exitCode !== null) continue
    // Wrangler starts a child process that has to be stopped too
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(job.pid), '/T', '/F'], { stdio: 'ignore' })
    else job.kill()
  }
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const job of jobs) job.on('exit', stop)
