import type { SessionBinding, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionSeq } from '@deepseek-ai/dsh-session/types'
import type { Host, SessionId } from './contract.ts'
import type { Turn } from '../core/turn.ts'
import { projector } from './project.ts'

export interface History {
  turns: Turn[]
  loading: boolean
  older: boolean
  running: boolean
  error?: string
}

export const initialHistory: History = { turns: [], loading: true, older: false, running: false }

export class Feed {
  private ref: SessionReference
  private stops: (() => void)[] = []
  private frame = 0
  private disposed = false
  private binding?: SessionBinding

  constructor(host: Host, session: SessionId, private publish: (state: History) => void, cut?: number, through?: number) {
    const project = projector(session)
    this.ref = host.sessions.retain(session, { source: 'adhdCanvas', facets: { conversation: true } })
    void this.ref.ready.then(binding => {
      if (this.disposed) return
      this.binding = binding
      if (through !== undefined && binding.session.getSnapshot().hasMore) {
        void binding.session.loadThrough(through as SessionSeq)
      }
      const chat = host.uiConversation.binding(binding).target('chat')
      const render = () => {
        this.frame = 0
        const view = chat.getSnapshot()
        const state = binding.session.getSnapshot()
        const events = binding.eventSource.getSnapshot()
        this.publish({
          turns: view ? project(view, events, cut) : [],
          running: state.running, loading: state.openState === 'loading' || state.loadingOlder,
          older: state.hasMore && (cut === undefined || (events.entries[0]?.event.seq ?? Infinity) > cut + 1),
          error: state.openError?.message ?? (state.removed ? '会话已移除' :
            state.historyLoadStatus === 'error' ? '读取较早的对话失败' : undefined),
        })
      }
      const changed = () => { if (!this.frame) this.frame = requestAnimationFrame(render) }
      this.stops.push(chat.subscribe(changed), binding.session.subscribe(changed))
      changed()
    }).catch(error => {
      if (!this.disposed) this.publish({ ...initialHistory, loading: false, error: String(error) })
    })
  }

  async older() { await this.binding?.session.loadOlder() }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.stops.forEach(stop => stop())
    this.ref.release()
  }
}
