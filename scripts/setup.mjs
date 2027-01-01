// Creates .dev.vars with secrets for local development
import { existsSync, writeFileSync } from 'node:fs'
import { makeSecrets } from './secrets.mjs'

if (existsSync('.dev.vars')) console.log('.dev.vars is already there, keeping it.')
else {
  const secrets = await makeSecrets('https://localhost')
  writeFileSync('.dev.vars', Object.entries(secrets).map(([k, v]) => `${k}='${v}'`).join('\n') + '\n', { mode: 0o600 })
  console.log('Wrote .dev.vars')
}
