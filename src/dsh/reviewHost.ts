import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type { AuxiliaryModel, AuxiliarySlot } from '@deepseek-ai/dsh-auxiliary-model'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { ModelSelection } from '@deepseek-ai/dsh-agent/types'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type {} from '@deepseek-ai/dsh-user-approval'
import type { Session } from '@deepseek-ai/dsh-session'
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { z } from 'zod'
import { reviewPath } from './data.ts'

const routeId = z.string().trim().min(1).max(512)
const forkRequest = z.strictObject({
  sessionId: z.string().min(1), atSeq: z.int().nonnegative(),
  primary: z.strictObject({ provider: routeId, model: routeId, reasoningEffort: routeId.optional() }).optional(),
})

// Sample the task preference once. The Agent retains its tools and owns both
// model calls. Only the routing and supported effort come from prepareCall.
async function reviewModel(ctx: Context, slot: AuxiliarySlot | undefined,
  primary: z.infer<typeof forkRequest>['primary'], signal: AbortSignal): Promise<ModelSelection> {
  if (!slot) {
    if (!primary) throw Error('没有可用的核实模型')
    return { ...primary, reasoningEffort: primary.reasoningEffort as ReasoningEffortId | undefined }
  }
  const chosen = await slot.resolve(primary, signal)
  const { config, adapterDefaults } = await ctx.llm.prepareCall(chosen.route, signal, chosen.configure)
  return {
    provider: config.provider, model: config.model,
    ...adapterDefaults.reasoningEffort ? {} : { reasoningEffort: config.reasoningEffort },
  }
}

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
  let slot: AuxiliarySlot | undefined
  ctx.inject?.(['auxiliaryModel'], scope => {
    // Use the service already loaded by this host, including its live settings.
    const Model = scope.auxiliaryModel.constructor as typeof AuxiliaryModel
    const bound = Model.bindSlot(scope, {
      id: 'adhdcanvas-review', label: { en: 'Answer verification', zh: '答案核实', 'zh-CN': '答案核实' },
      defaultModel: 'primary', defaultEffort: 'inherit', notice: 'history',
    })
    scope.effect(() => {
      slot = bound
      return () => { if (slot === bound) slot = undefined }
    }, 'Canvas review model')
  })
  ctx.inject?.(['sessionController', 'sandboxPolicy', 'permissionPresets', 'approval', 'llm'], scope => {
    // 0.4's client fork only creates ordinary chats. Only the owner may request
    // this fixed side-session plan, with no caller-supplied metadata or hooks.
    scope.effect(() => scope.connection.fetch.register({
      path: reviewPath, methods: ['POST'], requestBody: 'buffered',
      async fetch(request) {
        const parsed = forkRequest.safeParse(await request.json().catch(() => null))
        if (!parsed.success) return new Response(null, { status: 400 })
        let model: ModelSelection
        try {
          model = await reviewModel(scope, slot, parsed.data.primary, request.signal)
        } catch {
          return new Response(null, { status: request.signal.aborted ? 499 : 422 })
        }
        try {
          request.signal.throwIfAborted()
          const child = await scope.sessionController.forkSession(parsed.data.sessionId as SessionId, source => ({
            cut: { kind: 'exact', seq: parsed.data.atSeq as SessionSeq },
            meta: { origin: 'side', parentSession: source.header.id },
            afterPresetMount: (_ctx, agent) => {
              restrictReview(scope, agent.session)
              // Client selectModel also overwrites the default for new chats.
              agent.model.select(model)
            },
          }))
          return Response.json(child, { headers: { 'cache-control': 'no-store' } })
        } catch {
          return new Response(null, { status: request.signal.aborted ? 499 : 502 })
        }
      },
    }), 'Canvas review sessions')
  })
}
