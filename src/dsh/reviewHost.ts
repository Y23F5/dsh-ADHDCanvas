import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type { AuxiliaryModel, AuxiliarySlot } from '@deepseek-ai/dsh-auxiliary-model'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { ModelSelection } from '@deepseek-ai/dsh-agent/types'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import type {} from '@deepseek-ai/dsh-user-approval'
import type {} from '@deepseek-ai/dsh-tools'
import type { Session } from '@deepseek-ai/dsh-session'
import type { SessionId, SessionSeq } from '@deepseek-ai/dsh-session/types'
import { z } from 'zod'
import { reviewPath } from './data.ts'

const routeId = z.string().trim().min(1).max(512)
const forkRequest = z.strictObject({
  sessionId: z.string().min(1), atSeq: z.int().nonnegative(),
  primary: z.strictObject({ provider: routeId, model: routeId, reasoningEffort: routeId.optional() }).optional(),
})

// Resolve once so the audit and any follow-up check use the same Agent model.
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

const sources = new Set(['glob', 'grep', 'read', 'read_pdf', 'read_image', 'web_search', 'web_fetch'])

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
  ctx.inject?.(['sessionController', 'sandboxPolicy', 'permissionPresets', 'approval', 'llm', 'tools'], scope => {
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
            afterPresetMount: (childCtx, agent) => {
              restrictReview(scope, agent.session)
              const { tools } = childCtx
              // Web tools can join the Agent after the preset has mounted.
              const deny = tools.getAll(agent).map(tool => tool.name)
                .filter(name => name !== 'run_code' && !sources.has(name))
              tools.restrict({ deny })
              // A preset may also contribute its own tools after mounting.
              tools.guard(({ name }) => sources.has(name) ? undefined : '核实会话仅查询原始材料')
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
