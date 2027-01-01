import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { z } from 'zod'

/** Parses and validates a JSON body, or answers with 400 */
export async function read<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const bad = (detail?: string) =>
    new HTTPException(400, { res: Response.json({ error: 'bad-request', detail }, { status: 400 }) })
  if (!(c.req.header('Content-Type') ?? '').startsWith('application/json')) throw bad('expected JSON')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    throw bad('expected JSON')
  }
  const result = schema.safeParse(body)
  if (!result.success) throw bad(result.error.issues[0]?.path.join('.'))
  return result.data
}
