import type { SessionEventWindow } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ChatNode, ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { TurnLocation } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { blockText, splitResponse } from './activities.ts'
import { type Turn, turnId } from '../core/turn.ts'

function projectTurn(session: string, location: TurnLocation, rows: ChatNode[]): Turn {
  const input: string[] = []
  let attachments = false
  let model: string | undefined
  let error: string | undefined
  for (const row of rows) {
    switch (row.kind) {
      case 'user':
      case 'steering':
        attachments ||= row.data.content.some(part => part.type === 'file' || part.type === 'image')
        const content = row.data.content
        const text = content.filter(part => part.type === 'text').map(part => part.text).join('\n')
        input.push(text && content.some(part => part.type === 'image') ? text : blockText(content))
        break
      case 'turn-tail':
      case 'assistant-step': {
        const message = row.kind === 'turn-tail' ? row.data.closing?.finalNode : row.data.finalNode
        model = message?.requestConfig?.model ?? message?.providerMetadata?.model ?? model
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
    question: input.join('\n\n'), attachments, ...splitResponse(rows, !!reason), error,
    state: error ? 'error' : !reason ? 'running' : reason.kind === 'completed' ? 'done' : 'stopped',
  }
}

function firstAt(entries: SessionEventWindow['entries'], start: number) {
  let lo = 0, hi = entries.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (entries[mid]!.event.seq < start) lo = mid + 1
    else hi = mid
  }
  return lo
}

function modelAt(entries: SessionEventWindow['entries'], start: number, end: number) {
  // DSH emits a fresh header when the request configuration changes.
  // An assistant message can therefore refer back to a header from a prior turn.
  let answered = false
  for (let i = firstAt(entries, end + 1) - 1; i >= 0; i--) {
    const { event } = entries[i]!
    if (event.seq < start && !answered) break
    if (event.type === 'request/header') return event.data.header.config.model
    if (event.seq >= start && event.type === 'request/context') return event.data.model
    if (event.type === 'assistant/message') answered = true
    if (event.type === 'model/selection') break
  }
}

// The host enqueues user input before turn/start. Fork before admission to avoid replaying it twice.
export function replayCut(entries: SessionEventWindow['entries'], start: number) {
  let cut: number | undefined
  for (let i = firstAt(entries, start) - 1; i >= 0; i--) {
    const { event } = entries[i]!
    if (event.type === 'turn/end' || event.type === 'session/end-seed') return cut ?? event.seq
    if (event.type === 'agent/inbox/spliced' && event.data.inserted.length) cut = event.seq - 1
  }
  return cut ?? (start === 0 ? -1 : undefined)
}

// A DSH snapshot has stable keyed readers. Reuse settled turns across stream publications.
export function projector(session: string) {
  const cache = new Map<number, { location: TurnLocation; rows: ChatNode[]; turn: Turn }>()
  return (chat: ChatSnapshot, events: SessionEventWindow, cut?: number): Turn[] => {
    const turns: Turn[] = []
    for (const number of chat.timeline.turnOrder) {
      const location = chat.timeline.turns.get(number)
      if (!location || (cut !== undefined && (location.start?.seq ?? location.end?.seq ?? 0) <= cut)) continue
      const keys = chat.locations.getTurn(number)
      let entry = cache.get(number)
      const missingPrefix = events.change?.kind === 'prepend' && (entry?.turn.replayCut === undefined || !entry.turn.model)
      if (!entry || missingPrefix || entry.location.start !== location.start || entry.location.end !== location.end ||
          entry.rows.length !== keys.length ||
          keys.some((key, i) => chat.nodes.get(key) !== entry!.rows[i])) {
        const rows = keys.map(k => chat.nodes.get(k) as ChatNode).filter(Boolean)
        entry = { location, rows, turn: projectTurn(session, location, rows) }
        if (location.start) {
          entry.turn.model ??= modelAt(events.entries, location.start.seq, location.end?.seq ?? Infinity)
          entry.turn.replayCut = replayCut(events.entries, location.start.seq)
        }
        cache.set(number, entry)
      }
      const { turn } = entry
      if (turn.question || turn.answer || turn.activity.length || turn.error) turns.push(turn)
    }
    for (const number of cache.keys()) if (!chat.timeline.turns.has(number)) cache.delete(number)
    return turns
  }
}
