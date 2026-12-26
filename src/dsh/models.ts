import type { ModelSelection } from '@deepseek-ai/dsh-api-session-controller/types'
import type { Host, SessionId } from './contract.ts'

export type { ModelSelection }

export async function selectedModel(host: Host, id: SessionId) {
  return host.sessions.using(id, { source: 'adhdCanvas' }, async ref => {
    await ref.ready
    const directory = host.modelDirectories.directoryFor(id)
    const state = await directory.load()
    if (state.pending) throw Error('正在切换模型')
    return state.current
  })
}

// A fork only inherits events before its cut. Reapply a newer host selection to its own session.
export async function applyModel(host: Host, id: SessionId, desired: ModelSelection) {
  const directory = host.modelDirectories.directoryFor(id)
  const { current } = await directory.load()
  if (current?.provider === desired.provider && current.model === desired.model &&
    current.reasoningEffort === desired.reasoningEffort) return
  const result = await directory.select(desired)
  if (!result.ok) throw Error(result.error.message)
}
