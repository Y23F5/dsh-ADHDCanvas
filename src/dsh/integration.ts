import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ComponentType } from 'react'
import type { Canvas } from './board.ts'
import type { SessionId } from './contract.ts'
import { ownerOf } from '../core/graph.ts'
import { turnId } from '../core/turn.ts'

export type Location = { session: string; turn: number; seq?: number }
type Source = {
  splitQuestion?: (text: string) => { text: string; attachment: string } | undefined
  Selection?: ComponentType<{ session: string; turn: number; text: string; consume: () => boolean }>
  View: ComponentType<Location & { question: string; compact?: boolean }>
  fork: (at: Location, target: string) => void
}

export function createSources() {
  const provider = createSnapshotStore<Source | undefined>(undefined)
  function register(source: Source) {
    provider.set(source)
    return () => { if (provider.getSnapshot() === source) provider.set(undefined) }
  }
  return { provider, register }
}

export function pluginAPI(canvas: Canvas) {
  return {
    register: canvas.sources.register,
    open(at: Location, ask?: string) {
      const links = canvas.links.getSnapshot()
      let session = at.session
      for (let i = links.length - 1; i >= 0; i--) {
        const link = links[i]!
        if (session === link.session && at.seq !== undefined && at.seq <= link.cut) session = ownerOf(link.from)
      }
      const turn = turnId(session, at.turn)
      const draft = ask === undefined ? undefined : canvas.branch(canvas.rootOf(session), turn,
        ask ? { text: ask, offset: 0, prefix: '', suffix: '' } : undefined)
      canvas.open({ session: session as SessionId, turn, seq: at.seq, draft })
    },
  }
}
