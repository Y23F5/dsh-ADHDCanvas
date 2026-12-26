import type { SessionEventWindow } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ChatNode, ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { TurnLocation } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ContentBlock } from '@deepseek-ai/dsh-llm/types'
import { type Turn, turnId } from '../core/turn.ts'

export function blockText(blocks: readonly ContentBlock[]): string {
  return blocks.map(block => block.type === 'text' ? block.text : block.type === 'image' ? '〔图片〕' : '').join('\n')
}

function projectTurn(session: string, location: TurnLocation, rows: ChatNode[]): Turn {
  const input: string[] = []
  const output: string[] = []
  let model: string | undefined
  let error: string | undefined
  for (const row of rows) {
    switch (row.kind) {
      case 'user':
      case 'steering':
        input.push(blockText(row.data.content))
        break
      case 'assistant-step': {
        const message = row.data.finalNode
        model = message?.requestConfig?.model ?? message?.providerMetadata?.model ?? model
        const text = row.data.blocks.map(b => b.kind === 'text' ? b.text : '').join('')
        if (text.trim()) output.push(text)
        break
      }
      case 'turn-error': error = row.data.message; break
      case 'turn-max-tokens': error = '已达到本轮输出上限'; break
    }
  }
  const reason = location.end?.data.reason
  if (reason?.kind === 'error') error = reason.error.message
  if (reason?.kind === 'blocked') error = 'DSH 已拦截本轮请求'
  return {
    id: turnId(session, location.turn), session, number: location.turn, model,
    startSeq: location.start?.seq, endSeq: location.end?.seq,
    question: input.join('\n\n'), answer: output.join('\n\n'), error,
    state: error ? 'error' : !reason ? 'running' : reason.kind === 'completed' ? 'done' : 'stopped',
  }
}

// A DSH snapshot has stable keyed readers. Reuse settled turns across stream publications.
export function projector(session: string) {
  const cache = new Map<number, { location: TurnLocation; rows: ChatNode[]; turn: Turn }>()
  return (chat: ChatSnapshot, events: SessionEventWindow, cut?: number): Turn[] => {
    const turns: Turn[] = []
    let model: string | undefined
    let cursor = 0
    for (const number of chat.timeline.turnOrder) {
      const location = chat.timeline.turns.get(number)
      if (!location || (cut !== undefined && (location.start?.seq ?? location.end?.seq ?? 0) <= cut)) continue
      const end = location.end?.seq ?? Infinity
      while (cursor < events.entries.length && events.entries[cursor]!.event.seq <= end) {
        const { event } = events.entries[cursor++]!
        if (event.type === 'request/context') model = event.data.model
        if (event.type === 'request/header') model = event.data.header.config.model
      }
      const keys = chat.locations.getTurn(number)
      let entry = cache.get(number)
      if (!entry || entry.location !== location || entry.rows.length !== keys.length ||
          keys.some((key, i) => chat.nodes.get(key) !== entry!.rows[i])) {
        const rows = keys.map(k => chat.nodes.get(k) as ChatNode).filter(Boolean)
        entry = { location, rows, turn: projectTurn(session, location, rows) }
        entry.turn.model ??= model
        cache.set(number, entry)
      }
      const { turn } = entry
      if (turn.question || turn.answer || turn.error) turns.push(turn)
    }
    for (const number of cache.keys()) if (!chat.timeline.turns.has(number)) cache.delete(number)
    return turns
  }
}
