import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-storage-domain'
import { registerSuggestions } from './dsh/suggestHost.ts'
import { registerReviewSessions } from './dsh/reviewHost.ts'
import { z } from 'zod'
import { canvasPath, keyOf } from './dsh/data.ts'

export const name = 'adhdcanvas'
export const inject = ['connection', 'storageDomain']

const id = z.string().min(1)
const index = z.int().nonnegative()
const anchor = z.strictObject({ text: id, offset: index, prefix: z.string(), suffix: z.string() })
const mark = anchor.extend({ note: id.optional(), underline: z.boolean().optional() })
const destination = z.strictObject({ turn:id, anchor })
const extract = z.strictObject({
  id, source:destination, markdown:z.string().optional(), question:z.string(), model:z.string().optional(), version:z.enum(['original','revised']),
  sourceEnd:index.optional(), reviewId:id.optional(),
  targets:z.array(destination).min(1),
  evidence:z.array(z.strictObject({ turn:id, call:id, name:id, excerpt:id.optional() })),
})
const paper = z.strictObject({
  provider:id, version:id, source:id, title:id, label:id, page:z.int().positive(), image:z.boolean(), note:z.string().optional(),
})
const board = z.strictObject({
  extracts: z.array(extract).optional(),
  titles: z.record(id,z.string().max(80)).optional(),
  inputs: z.record(id, z.array(id)).optional(),
  quotes: z.record(id, anchor).optional(),
  notes: z.array(z.strictObject({ id, paper:paper.optional(), from: id.optional(), quote: mark.optional(), text: z.string() })).optional(),
  positions: z.record(id, z.strictObject({ x: z.number(), y: z.number() })),
  selected: id.optional(), history: z.record(id, index).optional(),
  folded: z.array(id).optional(), pins: z.array(id).optional(),
  sizes: z.record(id, z.strictObject({ width: z.number().positive(), height: z.number().positive() })).optional(),
})
const link = z.strictObject({
  created: index, root: id, session: id, from: id, cut: z.int().min(-1), sourceSeq: index.optional(),
  version: z.boolean().optional(), quote: anchor.optional(),
})
const review = z.strictObject({
  id, cut: index, sourceEnd: index, phase: z.enum(['preparing', 'auditing', 'checking', 'done', 'failed', 'cancelled']),
})
const entry = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('board'), id, value: board }),
  z.strictObject({ kind: z.literal('link'), id, value: link }),
  z.strictObject({ kind: z.literal('marks'), id, value: z.array(mark) }),
  z.strictObject({ kind: z.literal('review'), id, value: review }),
  z.strictObject({ kind: z.literal('audit'), id: z.literal('auto'), value: z.boolean() }),
])
const snapshot = z.strictObject({ revision: z.uuid(), entry })
const change = snapshot.extend({ base: z.uuid().nullable() })

// Encode opaque DSH identifiers for the per-record backend, including turn separators.
function key(entry: z.infer<typeof change>['entry']) {
  const bytes = new TextEncoder().encode(keyOf(entry))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function apply(ctx: Context) {
  registerSuggestions(ctx)
  registerReviewSessions(ctx)
  const domain = await ctx.storageDomain.open({
    name: 'adhdcanvas', version: 1, layout: 'per-record', tables: { entries: { valueSchema: snapshot } },
  })
  ctx.effect(() => () => domain.close(), 'Canvas storage')
  const table = domain.table('entries')
  let pending = Promise.resolve()
  // Exact Connection routes inherit DSH's owner admission and request limits.
  ctx.effect(() => ctx.connection.fetch.register({
    path: canvasPath, methods: ['GET', 'POST'], requestBody: 'buffered',
    async fetch(request) {
      if (request.method === 'GET') {
        await pending
        return Response.json(Array.from(table.entries(), ([, record]) => record), { headers: { 'cache-control': 'no-store' } })
      }
      const parsed = change.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return new Response(null, { status: 400 })
      const { base, revision, entry } = parsed.data
      const id = key(entry)
      const result = pending.then(async () => {
        const current = table.get(id)?.revision ?? null
        if (current === revision) return 204
        if (current !== base) return 409
        await table.put(id, { revision, entry })
        return 204
      })
      pending = result.then(() => {}, () => {})
      return new Response(null, { status: await result })
    },
  }), 'Canvas records')
}
