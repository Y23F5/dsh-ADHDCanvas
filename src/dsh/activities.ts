import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ContentBlock } from '@deepseek-ai/dsh-llm/types'
import type { Activity, Call } from '../core/activity.ts'

export function blockText(blocks: readonly ContentBlock[]): string {
  return blocks.map(block => block.type === 'text' ? block.text : block.type === 'image' ? '〔图片〕' :
    block.type === 'file' ? '〔附件〕' : '').join('\n')
}

function partial(block: ToolCallBlock) {
  const pairs = block.args.keys().map(k => [k, block.args.value(k) ?? block.args.text(k)])
  return pairs.length ? JSON.stringify(Object.fromEntries(pairs)) : ''
}

function call(block: ToolCallBlock, settled: boolean): Call {
  const base = {
    kind: 'tool' as const, id: block.callId, name: block.name,
    children: block.subCalls.map(child => call(child, settled)),
  }
  if ('kind' in block) {
    return { ...base, input: block.call?.argsRaw ?? partial(block), status: block.isError ? 'error' : 'done',
      start: block.callTime ?? undefined, end: block.time, output: blockText(block.content),
      error: block.error?.reason ?? block.error?.code }
  }
  return { ...base, input: block.phase === 'start' ? block.argsRaw : partial(block),
    start: block.phase === 'start' ? block.time : undefined,
    status: settled ? 'interrupted' : block.phase === 'start' ? 'running' : 'preparing' }
}

// Keep the original slot of a streamed call when the definitive call/result node arrives.
export function splitResponse(rows: ChatNode[], settled: boolean) {
  const activity: Activity[] = []
  const indices = new Map<string, number>()
  const tool = (item: Call) => {
    const index = indices.get(item.id)
    if (index === undefined) {
      indices.set(item.id, activity.length)
      activity.push(item)
    } else activity[index] = item
  }
  const tail = rows.find(row => row.kind === 'turn-tail')?.data.closing
  const last = tail ?? rows.findLast(row => row.kind === 'assistant-step')?.data
  let answer = ''
  for (const row of rows) {
    switch (row.kind) {
      case 'assistant-step': {
        const { step, blocks } = row.data
        const closing = step === last?.step && !blocks.some(b => b.kind === 'tool-call')
        for (const [i, block] of blocks.entries()) {
          const id = step + ':' + i
          if (block.kind === 'reasoning' && block.text.trim()) {
            activity.push({ kind: 'thought', id, text: block.text })
          } else if (block.kind === 'text') {
            if (closing) answer += block.text
            else if (block.text.trim()) activity.push({ kind: 'progress', id, text: block.text })
          } else if (block.kind === 'tool-call' && !indices.has(block.callId)) {
            tool({ kind: 'tool', id: block.callId, name: block.name, input: block.argsRaw, children: [],
              status: settled ? 'interrupted' : 'preparing' })
          }
        }
        break
      }
      case 'tool-call': tool(call(row.data.root, settled)); break
      case 'model-retry':
        for (const retry of row.data.attempts) activity.push({
          kind: 'retry', id: retry.retryId + ':' + retry.retry, status: retry.retryState,
          attempt: retry.retry, message: retry.failure.message, delay: retry.delayMs,
        })
        break
    }
  }
  return { answer, activity }
}
