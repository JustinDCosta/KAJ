/**
 * Builds the Android app.
 *
 *   node scripts/android.mjs debug             debug build, uses the server on this computer
 *   node scripts/android.mjs shrunk            debug build with R8, for the phone tests before a release
 *   node scripts/android.mjs release           signed bundle and APK
 *   node scripts/android.mjs keys              creates the upload key
 *   node scripts/android.mjs hash              debug key for ANDROID_KEYS
 *   node scripts/android.mjs hash AA:BB:...    converts a SHA-256 fingerprint for ANDROID_KEYS
 */
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'

const [what = 'debug', fingerprint] = process.argv.slice(2)
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', ...options })
const node = (file, args, options) => run(process.execPath, [`node_modules/${file}`, ...args], options)
const gradle = (...tasks) => {
  const args = [...tasks, '--console=plain', '-q']
  if (process.platform === 'win32') run('cmd', ['/c', '.\\gradlew.bat', ...args], { cwd: 'android' })
  else run('./gradlew', args, { cwd: 'android' })
}
const fail = (text) => {
  console.error(text)
  process.exit(1)
}

/** Web files for the Android app */
function web(env = {}) {
  node('vite/bin/vite.js', ['build', '--mode', 'android', '--logLevel', 'warn'], { env: { ...process.env, ...env } })
  node('@capacitor/cli/bin/capacitor', ['sync', 'android'], { stdio: 'ignore' })
}

const KEYS = 'android/keystore.properties'
const keytool = process.env.JAVA_HOME ? resolve(process.env.JAVA_HOME, 'bin/keytool') : 'keytool'

if (what === 'keys') {
  if (existsSync(KEYS)) fail(`There is a key already, see ${KEYS}. Google Play accepts updates only from the same key.`)
  const password = randomBytes(24).toString('base64url')
  execFileSync(
    keytool,
    ['-genkeypair', '-keystore', 'android/upload.jks', '-alias', 'upload', '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000', '-dname', 'CN=KAJ', '-storepass:env', 'KAJ_KEY', '-keypass:env', 'KAJ_KEY'],
    { stdio: 'inherit', env: { ...process.env, KAJ_KEY: password } },
  )
  writeFileSync(KEYS, `storeFile=upload.jks\nstorePassword=${password}\nkeyAlias=upload\n`)
  console.log(`Made android/upload.jks. Keep a copy of it and of ${KEYS} somewhere safe. Neither is committed.`)
} else if (what === 'debug' || what === 'shrunk') {
  web({ VITE_API: process.env.VITE_API ?? 'http://localhost:8787' })
  gradle('assembleDebug', ...(what === 'shrunk' ? ['-Pshrunk'] : []))
  console.log('android/app/build/outputs/apk/debug/app-debug.apk')
} else if (what === 'release') {
  const api = process.env.VITE_API ?? /^VITE_API=(.*)$/m.exec(readFileSync('.env', 'utf8'))?.[1]?.trim()
  if (!api?.startsWith('https://')) fail('Set VITE_API in .env to the address of your server first, such as https://kaj.example.workers.dev')
  if (!existsSync(KEYS)) fail('There is no key to sign with. Run: node scripts/android.mjs keys')
  web()
  gradle('bundleRelease', 'assembleRelease')
  console.log('android/app/build/outputs/bundle/release/app-release.aab')
} else if (what === 'hash') {
  const store = resolve(process.env.ANDROID_USER_HOME ?? resolve(homedir(), '.android'), 'debug.keystore')
  const sha256 = fingerprint
    ? Buffer.from(fingerprint.replaceAll(':', ''), 'hex')
    : createHash('sha256')
        .update(execFileSync(keytool, ['-exportcert', '-keystore', store, '-alias', 'androiddebugkey', '-storepass', 'android'], { stdio: ['ignore', 'pipe', 'ignore'] }))
        .digest()
  if (sha256.length !== 32) fail('That is not a SHA-256 fingerprint.')
  console.log(sha256.toString('base64url'))
} else fail('Use debug, shrunk, release, keys or hash.')
