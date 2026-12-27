import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { z } from 'zod'
import { reviewPath } from './data.ts'

const forkRequest = z.strictObject({ sessionId: z.string().min(1), atSeq: z.int().nonnegative() })

export function registerReviewSessions(ctx: Context) {
  ctx.inject?.(['sessionController'], scope => {
    // 0.4's client fork only creates ordinary chats. Only the owner may request
    // this fixed side-session plan, with no caller-supplied metadata or hooks.
    scope.effect(() => scope.connection.fetch.register({
      path: reviewPath, methods: ['POST'], requestBody: 'buffered',
      async fetch(request) {
        const parsed = forkRequest.safeParse(await request.json().catch(() => null))
        if (!parsed.success) return new Response(null, { status: 400 })
        try {
          request.signal.throwIfAborted()
          const child = await scope.sessionController.forkSession(parsed.data.sessionId as SessionId, source => ({
            cut: { kind: 'exact', seq: parsed.data.atSeq as SessionSeq },
            meta: { origin: 'side', parentSession: source.header.id },
          }))
          return Response.json(child, { headers: { 'cache-control': 'no-store' } })
        } catch {
          return new Response(null, { status: request.signal.aborted ? 499 : 502 })
        }
      },
    }), 'Canvas review sessions')
  })
}
