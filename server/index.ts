import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { auth, removeUser, userById } from './auth'
import { gateUser } from './gate'
import { isPushService, publicKeyOf } from './push'
import { read } from './read'
import { restore } from './restore'
import { actsBody, deviceBody, openBody, pushBody, syncBody } from './schema'
import { isApp, makeTicket, readTicket, sameOrigin, signedIn, type App } from './session'
import type { Env } from './env'

export { Space } from './space'

const app = new Hono<App>().basePath('/api')

app.use(async (c, next) => {
  const origin = c.req.header('Origin')
  const fromApp = origin !== undefined && isApp(origin)
  if (fromApp && c.req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      },
    })
  }
  await next()
  if (c.res.status === 101) return
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  if (fromApp) {
    // No Allow-Credentials, the app uses a token instead of cookies
    c.header('Access-Control-Allow-Origin', origin)
    c.header('Vary', 'Origin')
  }
})
app.use(sameOrigin)
app.use(bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: 'too-big' }, 413) }))

app.get('/config', (c) => c.json({ push: publicKeyOf(c.env.VAPID_KEY), now: Date.now() }))
app.route('/auth', auth)
app.route('/restore', restore)

const space = (c: { env: Env; get(key: 'who'): App['Variables']['who'] }) => c.env.SPACE.getByName(c.get('who').user)

app.get('/me', signedIn, async (c) => {
  const user = await userById(c.env, c.get('who').user)
  return user ? c.json({ email: user.email, session: c.get('who').session }) : c.json({ error: 'signed-out' }, 401)
})

app.post('/sync', signedIn, async (c) => {
  const body = await read(c, syncBody)
  return c.json(await space(c).sync(body, c.get('who').session))
})

app.post('/act', signedIn, async (c) => {
  const { acts } = await read(c, actsBody)
  await space(c).act(acts, c.get('who').session)
  return c.json({ ok: true })
})

/** For browsers that get a push late: is this still open? */
app.post('/open', signedIn, async (c) => {
  const { group } = await read(c, openBody)
  return c.json({ open: await space(c).isOpen(group, c.get('who').session) })
})

app.post('/device', signedIn, async (c) => {
  const { acts, tz, h12, cursor } = await read(c, deviceBody)
  return c.json(await space(c).device(acts, tz, h12, cursor, c.get('who').session))
})

app.post('/push', signedIn, async (c) => {
  const body = await read(c, pushBody)
  if (!isPushService(body.endpoint)) return c.json({ error: 'bad-request', detail: 'endpoint' }, 400)
  const { session, kind } = c.get('who')
  await space(c).subscribe(body, session, kind)
  return c.json({ ok: true })
})
app.delete('/push', signedIn, async (c) => {
  await space(c).forget(c.get('who').session)
  return c.json({ ok: true })
})
app.post('/push/test', signedIn, async (c) => {
  await gateUser(c, 'push-test', 10, 10)
  return c.json({ sent: await space(c).testPush(c.get('who').session) })
})

app.get('/export', signedIn, async (c) => {
  await gateUser(c, 'export', 20, 60)
  const user = await userById(c.env, c.get('who').user)
  const data = await space(c).dump()
  c.header('Content-Disposition', 'attachment; filename="kaj-export.json"')
  return c.json({ app: 'KAJ', email: user?.email, exported: new Date().toISOString(), ...data })
})

app.post('/live', signedIn, async (c) => c.json({ ticket: await makeTicket(c.env, c.get('who')) }))
app.get('/live', async (c) => {
  if (c.req.header('Upgrade') !== 'websocket') return c.json({ error: 'bad-request' }, 426)
  const who = await readTicket(c.env, c.req.query('ticket') ?? '')
  if (!who) return c.json({ error: 'signed-out' }, 401)
  return c.env.SPACE.getByName(who.user).fetch(
    new Request('https://space/live', { headers: { Upgrade: 'websocket', 'x-session': who.session } }),
  )
})

app.notFound((c) => c.json({ error: 'not-found' }, 404))
app.onError((error, c) => {
  if (error instanceof HTTPException) return error.getResponse()
  if (error.message === 'full') return c.json({ error: 'full' }, 507)
  console.error(error)
  return c.json({ error: 'server' }, 500)
})

export default {
  fetch: app.fetch,
  async scheduled(_event, env) {
    const now = Date.now()
    const { results: doomed } = await env.DB.prepare('SELECT id FROM users WHERE doomed = 1 LIMIT 40').all<{ id: string }>()
    for (const { id } of doomed) await removeUser(env, id).catch(console.error)

    // Already locked, so their browsers shouldn't get notifications any more
    const { results: old } = await env.DB.prepare('SELECT id, user FROM sessions WHERE expires < ? LIMIT 200').bind(now).all<{ id: string; user: string }>()
    for (const user of new Set(old.map((s) => s.user)))
      await env.SPACE.getByName(user).signOut(old.filter((s) => s.user === user).map((s) => s.id))
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(old.map((s) => s.id))),
      env.DB.prepare('DELETE FROM restore_keys WHERE session NOT IN (SELECT id FROM sessions)'),
      env.DB.prepare('DELETE FROM challenges WHERE expires < ?').bind(now),
      env.DB.prepare('DELETE FROM hits WHERE reset < ?').bind(now),
    ])
  },
} satisfies ExportedHandler<Env>
