/**
 * Deploys to Cloudflare. Run `npx wrangler login` once before.
 *
 * The first run creates the database and the secrets and saves the server address in .env for the Android app.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeSecrets } from './secrets.mjs'

const NAME = 'kaj'
const fail = (text) => {
  console.error(`\n${text}`)
  process.exit(1)
}
const node = (file, args, options) => spawnSync(process.execPath, [`node_modules/${file}`, ...args], { encoding: 'utf8', ...options })
/** Runs wrangler with its output visible */
const show = (args, why) => node('wrangler/bin/wrangler.js', args, { stdio: 'inherit' }).status && fail(why)
/** Runs wrangler and returns the output */
const ask = (args) => node('wrangler/bin/wrangler.js', args, { stdio: ['ignore', 'pipe', 'pipe'] })
const setting = (name) => new RegExp(`^${name}=(.*)$`, 'm').exec(readFileSync('.env', 'utf8'))?.[1].trim() ?? ''

const contact = setting('VITE_CONTACT')
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) || contact.endsWith('@example.com'))
  fail('Set VITE_CONTACT in .env first. It is shown in the privacy policy, and people write to it, so use an address you read.')

// Database

const found = ask(['d1', 'list', '--json'])
if (found.status) fail(`Cloudflare did not answer. Have you run "npx wrangler login"?\n${found.stderr || found.stdout}`)
let id = JSON.parse(found.stdout.slice(found.stdout.indexOf('['))).find((d) => d.name === NAME)?.uuid
if (!id) {
  show(['d1', 'create', NAME], 'The database could not be created.')
  const again = ask(['d1', 'list', '--json']).stdout
  id = JSON.parse(again.slice(again.indexOf('['))).find((d) => d.name === NAME)?.uuid ?? fail('The new database cannot be found.')
}
const config = readFileSync('wrangler.jsonc', 'utf8')
if (!config.includes(id)) {
  const noted = config.replace(/"database_name": "kaj",( "database_id": "[^"]*",)?/, `"database_name": "${NAME}", "database_id": "${id}",`)
  if (!noted.includes(id)) fail(`Add "database_id": "${id}" to the database in wrangler.jsonc.`)
  writeFileSync('wrangler.jsonc', noted)
}
show(['d1', 'migrations', 'apply', NAME, '--remote'], 'The database could not be brought up to date.')

// Website and server

/** Builds and uploads. Returns the address. */
async function upload() {
  if (node('vite/bin/vite.js', ['build', '--logLevel', 'warn'], { stdio: 'inherit' }).status) fail('The website could not be built.')
  // Only send secrets that don't exist yet. A new PEPPER would invalidate all passwords, and a new VAPID_KEY all
  // browser subscriptions.
  const list = ask(['secret', 'list', '--name', NAME])
  const isNew = list.status !== 0 && /Worker .*not found/i.test(list.stderr + list.stdout)
  if (list.status && !isNew) fail(`Could not find out which secrets are there. Nothing was uploaded.\n${list.stderr}`)
  const known = isNew ? '' : list.stdout
  const missing = Object.entries(await makeSecrets(`mailto:${contact}`)).filter(([name]) => !known.includes(`"${name}"`))
  const folder = mkdtempSync(join(tmpdir(), 'kaj-'))
  const file = join(folder, 'secrets.json')
  try {
    writeFileSync(file, JSON.stringify(Object.fromEntries(missing)), { mode: 0o600 })
    const run = ask(['deploy', ...(missing.length ? ['--secrets-file', file] : [])])
    console.log(run.stdout)
    if (run.status) fail(run.stderr)
    return /https:\/\/[\w.-]+\.workers\.dev/.exec(run.stdout)?.[0]
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

const address = await upload()
if (address && !setting('VITE_API')) {
  writeFileSync('.env', readFileSync('.env', 'utf8').replace(/^VITE_API=.*$/m, `VITE_API=${address}`))
  console.log(`Noted ${address} in .env. Uploading once more, now that the pages know it.`)
  await upload()
}
console.log(`\nKAJ is at ${setting('VITE_API')}`)
if (/"ANDROID_KEYS": ""/.test(readFileSync('wrangler.jsonc', 'utf8')))
  console.log('ANDROID_KEYS in wrangler.jsonc is still empty. Until it is set, a new phone cannot sign in by itself. See docs/RELEASE.md.')
