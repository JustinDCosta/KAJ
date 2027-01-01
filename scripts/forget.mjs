/**
 * Deletes an account by email address, for people who can't log in any more.
 * The data is removed in the next nightly run.
 *
 *   node scripts/forget.mjs someone@example.com
 */
import { spawnSync } from 'node:child_process'

const email = process.argv[2]?.trim().toLowerCase()
if (!email || !/^[^\s'"\\]+@[^\s'"\\]+$/.test(email)) {
  console.error('Usage: node scripts/forget.mjs someone@example.com')
  process.exit(1)
}
const run = spawnSync(
  'npx',
  ['wrangler', 'd1', 'execute', 'kaj', '--remote', '--command', `"UPDATE users SET doomed = 1 WHERE email = '${email}' RETURNING created"`],
  { stdio: 'inherit', shell: true },
)
process.exit(run.status ?? 1)
