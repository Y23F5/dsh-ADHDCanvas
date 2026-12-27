import { suggestionPath, type prepareSuggestion, type Suggestion } from '../core/suggest.ts'
import type { Host, SessionId } from './contract.ts'
import { selectedModel } from './models.ts'

type Carrier = { __DSH_TRANSPORT__?: { fetch?: (url: string, init: RequestInit) => Promise<Response> } }

export async function suggest(host: Host, source: SessionId, prepared: ReturnType<typeof prepareSuggestion>, signal: AbortSignal): Promise<Suggestion> {
  signal.throwIfAborted()
  if (!prepared.excerpt.trim()) throw Error('请先选取一段解释。')
  if (!prepared.tools.length && !prepared.targets.length) throw Error('没有可供核对的原句或工具记录。')
  const selection = await selectedModel(host, source)
  signal.throwIfAborted()
  if (!selection) throw Error('当前会话没有可用的 DSH 模型。')
  const { provider, model, reasoningEffort } = selection
  const request = (globalThis as Carrier).__DSH_TRANSPORT__?.fetch ?? fetch
  const response = await request(new URL(suggestionPath.slice(1), document.baseURI).href, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal,
    body: JSON.stringify({ provider, model, reasoningEffort, prompt: prepared.prompt }),
  })
  signal.throwIfAborted()
  if (!response.ok) {
    if (response.status === 404) throw Error('当前 DSH 未提供找依据服务，可手动带回。')
    if (response.status === 422) throw Error('模型输出超出限制，未采纳截断的建议。')
    if (response.status === 504) throw Error('找依据超时，可缩小材料范围或手动带回。')
    throw Error('DSH 未能生成完整建议，可手动带回。')
  }
  const answer = await response.text()
  signal.throwIfAborted()
  return prepared.parse(answer)
}
