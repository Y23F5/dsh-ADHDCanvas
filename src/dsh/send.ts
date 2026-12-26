import type { InboxState } from '@deepseek-ai/dsh-agent/types'
import { applyModel, selectedModel, type ModelSelection } from './models.ts'
import type { Anchor } from '../core/quote.ts'
import type { Card } from '../core/graph.ts'
import type { Turn } from '../core/turn.ts'
import type { Canvas } from './board.ts'
import type { Host, SessionId } from './contract.ts'

export async function prompt(host: Host, id: SessionId, question: string, model?: ModelSelection | null, signal?: AbortSignal) {
  await host.sessions.using(id, { source: 'adhdCanvas' }, async ref => {
    const { session } = await ref.ready
    const state = session.getSnapshot()
    if (state.removed || state.openError) throw Error(state.openError?.message || '会话已移除')
    if (state.running) throw Error('当前会话正在回答，请等待完成或另开分支')
    const queue = session.projections.faceOf('inbox').getSnapshot() as InboxState | undefined
    if (state.pendingSubmissions.length || queue?.['next-turn'].length ||
        queue?.['next-step'].some(message => message.source.kind === 'user')) {
      throw Error('DSH 有待发送问题，请先在对话中处理队列')
    }
    if (model) await applyModel(host, id, model)
    else if (host.modelDirectories.directoryFor(id).store.getSnapshot().pending) throw Error('正在切换模型')
    signal?.throwIfAborted()
    const receipt = session.beginSubmission({ mode: 'queue', text: question, attachments: [] })
    try {
      const result = await session.prompt([{ type: 'text', text: question }], 'queue', signal, receipt.requestId)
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
  canvas.remember({ root: canvas.rootOf(from.session), session: id, from: from.id, sourceSeq: from.startSeq, cut: endSeq, quote })
  return id
}

export async function cancel(host: Host, id: SessionId) {
  return host.sessions.using(id, { source: 'adhdCanvas' }, async ref => {
    const result = await (await ref.ready).session.cancel()
    if (!result.ok) throw Error(result.error.message)
  })
}

export async function regenerate(canvas: Canvas, card: Card) {
  const { turn, quote } = card
  const source = turn.session as SessionId
  if (!turn.question || turn.replayCut === undefined || turn.attachments) throw Error('这轮提问需要从原会话重新发送')
  const model = await selectedModel(canvas.host, source)
  const cut = turn.replayCut
  const session = cut >= 0
    ? await canvas.host.sessions.fork({ sessionId: source, atSeq: cut })
    : await canvas.createInWorkspace(source)
  await prompt(canvas.host, session, turn.question, model)
  canvas.remember({ root: canvas.rootOf(source), session, from: turn.id, sourceSeq: turn.startSeq, cut, version: true, quote })
  canvas.reviews.watch(session, turn.number - 1, turn.question)
  canvas.submitted.set(session, { after: turn.number - 1, text: turn.question })
  return session
}
