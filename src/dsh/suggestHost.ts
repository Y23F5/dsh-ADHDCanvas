import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { ReasoningEffortId, StreamChunk } from '@deepseek-ai/dsh-llm'
import { z } from 'zod'
import { answerLimit, promptLimit, suggestionInstructions, suggestionPath } from '../core/suggest.ts'

const routeId = z.string().trim().min(1).max(512)
const requestSchema = z.strictObject({
  provider: routeId,
  model: routeId,
  reasoningEffort: routeId.optional(),
  prompt: z.string().min(1).max(promptLimit),
})

// Keep only visible text. The authoritative block-end replaces its deltas.
// Reject prematurely closed streams even when they happen to contain valid JSON.
async function complete(chunks: AsyncIterable<StreamChunk>, signal: AbortSignal) {
  const blocks = new Map<number, string>()
  let size = 0
  for await (const chunk of chunks) {
    signal.throwIfAborted()
    if (chunk.type === 'finish') {
      if (chunk.reason.kind === 'max-tokens') return new Response(null, { status: 422 })
      if (chunk.reason.kind !== 'stop') break
      const answer = [...blocks.values()].join('')
      if (!answer.trim()) break
      return new Response(answer, { headers: { 'cache-control': 'no-store' } })
    }
    if (chunk.type === 'tool-call-delta' || (chunk.type === 'block-end' && chunk.block.type === 'tool-call')) break
    if (chunk.type !== 'text-delta' && !(chunk.type === 'block-end' && chunk.block.type === 'text')) continue
    const previous = blocks.get(chunk.index) ?? ''
    const next = chunk.type === 'text-delta' ? previous + chunk.text :
      chunk.block.type === 'text' ? chunk.block.text : ''
    size += next.length - previous.length
    if (size > answerLimit || blocks.size > 64) return new Response(null, { status: 422 })
    blocks.set(chunk.index, next)
  }
  return new Response(null, { status: 502 })
}

export function registerSuggestions(ctx: Context) {
  // Running without an LLM service must not affect reading or saving.
  ctx.inject?.(['llm'], scope => {
    const shutdown = new AbortController()
    scope.effect(() => {
      const unregister = scope.connection.fetch.register({
        path: suggestionPath, methods: ['POST'], requestBody: 'buffered',
        async fetch(request) {
          const body = requestSchema.safeParse(await request.json().catch(() => null))
          if (!body.success) return new Response(null, { status: 400 })
          const { provider, model, reasoningEffort, prompt } = body.data
          const timeout = AbortSignal.timeout(90_000)
          const signal = AbortSignal.any([request.signal, shutdown.signal, timeout])
          try {
            signal.throwIfAborted()
            // A one-shot LLM request has no Agent, inherited messages, Session
            // identity, working directory, permissions or callable tools.
            const chunks = scope.llm.stream({
              provider, model, reasoningEffort: reasoningEffort as ReasoningEffortId | undefined,
              system: suggestionInstructions, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
              maxTokens: 2_048, signal,
            })
            const response = await complete(chunks, signal)
            signal.throwIfAborted()
            return response
          } catch {
            // Do not forward provider diagnostics containing request data.
            return new Response(null, { status: timeout.aborted ? 504 : signal.aborted ? 499 : 502 })
          }
        },
      })
      return () => { shutdown.abort(); return unregister() }
    }, 'Canvas suggestions')
  })
}
