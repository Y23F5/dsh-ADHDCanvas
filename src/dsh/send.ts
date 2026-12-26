import { applyModel, type ModelSelection } from './models.ts'
import type { Anchor } from '../core/quote.ts'
import type { Turn } from '../core/turn.ts'
import type { Canvas } from './board.ts'
import type { Host, SessionId } from './contract.ts'

export async function prompt(host: Host, id: SessionId, question: string, model?: ModelSelection | null) {
  await host.sessions.using(id, { source: 'adhdCanvas' }, async ref => {
    const { session } = await ref.ready
    const state = session.getSnapshot()
    if (state.removed || state.openError) throw Error(state.openError?.message || '会话已移除')
    if (state.running) throw Error('当前会话正在回答，请等待完成或另开分支')
    if (model) await applyModel(host, id, model)
    else if (host.modelDirectories.directoryFor(id).store.getSnapshot().pending) throw Error('正在切换模型')
    const receipt = session.beginSubmission({ mode: 'queue', text: question, attachments: [] })
    try {
      const result = await session.prompt([{ type: 'text', text: question }], 'queue', undefined, receipt.requestId)
      if (!result.ok) throw Error(result.error.message)
    } catch (error) {
      receipt.abandon()
      throw error
    }
  })
}

export async function branch(canvas: Canvas, from: Turn, quote?: Anchor) {
  const { endSeq } = from
  if (endSeq === undefined) throw Error('这轮对话尚未结束')
  const id = await canvas.host.sessions.fork({ sessionId: from.session as SessionId, atSeq: endSeq })
  canvas.remember({ root: canvas.rootOf(from.session), session: id, from: from.id, cut: endSeq, quote })
  return id
}

export async function cancel(host: Host, id: SessionId) {
  return host.sessions.using(id, { source: 'adhdCanvas' }, async ref => {
    const result = await (await ref.ready).session.cancel()
    if (!result.ok) throw Error(result.error.message)
  })
}
