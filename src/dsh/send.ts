import type { InboxState } from '@deepseek-ai/dsh-agent/types'
import { applyModel, selectedModel, type ModelSelection } from './models.ts'
import { withQuote, type Anchor } from '../core/quote.ts'
import type { Card } from '../core/graph.ts'
import type { Turn } from '../core/turn.ts'
import type { Canvas } from './board.ts'
import type { Host, SessionId } from './contract.ts'

type Image = { name: string; url: string }
type PromptOptions = { images?: Image[]; model?: ModelSelection | null; signal?: AbortSignal; after?: Turn }

export async function prompt(host: Host, id: SessionId, question: string, { model, signal, after, images = [] }: PromptOptions = {}) {
  await host.sessions.using(id, { source: 'adhdCanvas', facets: after ? { conversation: true } : undefined }, async ref => {
    const binding = await ref.ready
    const { session } = binding
    const state = session.getSnapshot()
    if (state.removed || state.openError) throw Error(state.openError?.message || '会话已移除')
    if (state.running) throw Error('当前会话正在回答，请等待完成或另开分支')
    if (after) {
      const timeline = host.uiConversation.binding(binding).target('chat').getSnapshot()?.timeline
      if (!timeline || timeline.turnOrder.at(-1) !== after.number || timeline.turns.get(after.number)?.end?.seq !== after.endSeq)
        throw Error('会话进度已更新，请确认提问位置后再发送')
    }
    const queue = session.projections.faceOf('inbox').getSnapshot() as InboxState | undefined
    if (state.pendingSubmissions.length || queue?.['next-turn'].length ||
        queue?.['next-step'].some(message => message.source.kind === 'user')) {
      throw Error('DSH 有待发送问题，请先在对话中处理队列')
    }
    if (model) await applyModel(host, id, model)
    else if (host.modelDirectories.directoryFor(id).store.getSnapshot().pending) throw Error('正在切换模型')
    signal?.throwIfAborted()
    const receipt = session.beginSubmission({ mode: 'queue', text: question,
      attachments: images.map(({name,url}) => ({type:'image', value:{name,previewUrl:url}})) })
    try {
      const result = await session.prompt([{ type: 'text', text: question }, ...images.map(({name,url}) => ({
        type:'image' as const, mediaType:'image/png' as const, name, data:url.slice(url.indexOf(',')+1),
      }))], 'queue', signal, receipt.requestId)
      if (!result.ok) throw Error(result.error.message)
    } catch (error) {
      receipt.abandon()
      throw error
    }
  })
}

export async function cancel(host: Host, id: SessionId) {
  return host.sessions.using(id, { source: 'adhdCanvas' }, async ref => {
    const result = await (await ref.ready).session.cancel()
    if (!result.ok) throw Error(result.error.message)
  })
}

type Submission =
  | { kind: 'continue'; id: SessionId; turn?: Turn; text: string; quote?: Anchor }
  | { kind: 'branch'; turn: Turn; text: string; quote?: Anchor }
  | { kind: 'version'; turn: Turn; quote?: Anchor }

export async function submit(canvas: Canvas, action: Submission, images: Image[] = []) {
  const version = action.kind === 'version'
  const question = action.kind === 'version' ? action.turn.question : withQuote(action.text, action.quote)
  const after = (action.turn?.number ?? 0) - Number(version)
  let target: SessionId
  if (action.kind === 'continue') {
    const { turn, quote } = action
    target = turn ? turn.session as SessionId : action.id
    const key = turn?.id ?? target
    if (canvas.sending.has(key) || (turn && canvas.submitted.get(target)?.after === after))
      throw Error('上一条问题还在发送，请等待会话更新')
    canvas.sending.add(key)
    try {
      await prompt(canvas.host, target, question, { after: turn, images })
      if (turn && quote) {
        const board = canvas.storage.board(canvas.rootOf(target))
        const prefs = board.getSnapshot()
        board.set({ ...prefs, quotes: { ...prefs.quotes, [turn.id]: quote } })
      }
    } finally { canvas.sending.delete(key) }
  } else {
    const { turn, quote } = action
    if (version && (!question || turn.attachments)) throw Error('这轮提问需要从原会话重新发送')
    const cut = version ? turn.replayCut : turn.endSeq
    if (cut === undefined) throw Error('请等待这轮对话结束或载入更早记录')
    const source = turn.session as SessionId
    const model = await selectedModel(canvas.host, source)
    target = cut >= 0
      ? await canvas.host.sessions.fork({ sessionId: source, atSeq: cut, increaseTitle: true })
      : await canvas.createInWorkspace(source)
    await prompt(canvas.host, target, question, { model, images })
    canvas.remember({ root: canvas.rootOf(source), session: target, from: turn.id, sourceSeq: turn.startSeq, cut, version, quote })
    canvas.sources.provider.getSnapshot()?.fork({ session: source, turn: turn.number, seq: turn.startSeq }, target)
  }
  canvas.submitted.set(target, { after, text: question })
  canvas.reviews.watch(target, after, question)
  return target
}

export function regenerate(canvas: Canvas, { turn, quote }: Card) {
  return submit(canvas, { kind: 'version', turn, quote })
}
