import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type {} from '@deepseek-ai/dsh-user-approval'
import type { Session } from '@deepseek-ai/dsh-session'
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { z } from 'zod'
import { reviewPath } from './data.ts'

const forkRequest = z.strictObject({ sessionId: z.string().min(1), atSeq: z.int().nonnegative() })

function restrictReview(ctx: Context, session: Session) {
  const presets = ctx.permissionPresets
  if (presets.names.includes('read-only')) {
    if (presets.resolve('read-only').sandbox !== 'read-only') throw Error('只读权限配置无效')
    presets.set(session, 'read-only')
  } else {
    // 0.4 can ship without a named read-only preset. Seed only the new
    // session's durable knobs. "never" rejects all escalation requests.
    session.append('sandbox/mode', { mode: 'read-only' })
    session.append('approval/policy', { policy: 'never' })
    if (ctx.approval.overrideOf(session) !== 'never') throw Error('核实会话的审批设置未生效')
  }
  if (ctx.sandboxPolicy.resolve({ session }).mode !== 'read-only') throw Error('只读沙箱未生效')
}

export function registerReviewSessions(ctx: Context) {
  ctx.inject?.(['sessionController', 'sandboxPolicy', 'permissionPresets', 'approval'], scope => {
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
            afterPresetMount: (_ctx, agent) => restrictReview(scope, agent.session),
          }))
          return Response.json(child, { headers: { 'cache-control': 'no-store' } })
        } catch {
          return new Response(null, { status: request.signal.aborted ? 499 : 502 })
        }
      },
    }), 'Canvas review sessions')
  })
}
