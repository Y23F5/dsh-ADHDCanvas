import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createElement, type ComponentType } from 'react'
import type { Canvas } from './board.ts'
import type { MaterialAdapter } from './paper.ts'
import type { SessionId } from './contract.ts'
import { ownerOf } from '../core/graph.ts'
import { turnId } from '../core/turn.ts'

export type Location = { session: string; turn: number; seq?: number }
type ViewProps = Location & { question: string; compact?: boolean }
type SelectionProps = Location & { text: string; consume: () => boolean }
export type Source = {
  key?: string
  materials?: MaterialAdapter
  matches?: (at: Location) => boolean
  splitQuestion?: (text: string) => { text: string; attachment: string } | undefined
  Selection?: ComponentType<SelectionProps>
  View?: ComponentType<ViewProps>
  fork?: (at: Location, target: string) => void
}

export function createSources() {
  const registry = createSnapshotStore<readonly Source[]>([])
  const slots = new Map<string | number, { id: number; source: Source }>()
  let serial = 0
  const matches = (source: Source, at: Location) => source.matches?.(at) ?? true

  // Keep the same React component identities as sibling plugins load and unload.
  function View(props: ViewProps) {
    return Array.from(slots.values(), ({ id, source: s }) =>
      s.View && matches(s, props) ? createElement(s.View, { ...props, key: id }) : null)
  }
  function Selection(props: SelectionProps) {
    return Array.from(slots.values(), ({ id, source: s }) =>
      s.Selection && matches(s, props) ? createElement(s.Selection, { ...props, key: id }) : null)
  }
  function splitQuestion(text: string) {
    for (const source of registry.getSnapshot()) {
      const parts = source.splitQuestion?.(text)
      if (parts) return parts
    }
  }
  function fork(at: Location, target: string) {
    for (const source of registry.getSnapshot()) {
      if (source.fork && matches(source, at)) source.fork(at, target)
    }
  }
  type Provider = Required<Pick<Source, 'View' | 'splitQuestion' | 'fork'>> & Pick<Source, 'Selection'>
  const provider = createSnapshotStore<Provider | undefined>(undefined)
  function publish() {
    const next = Array.from(slots.values(), entry => entry.source)
    registry.set(next)
    provider.set(next.length ? {
      View, Selection: next.some(s => s.Selection) ? Selection : undefined, splitQuestion, fork,
    } : undefined)
  }
  function register(source: Source) {
    const entry = { source, id: ++serial }
    const key = source.key ?? entry.id
    slots.set(key, entry)
    publish()
    return () => {
      if (slots.get(key) !== entry) return
      slots.delete(key)
      publish()
    }
  }
  return { provider, register, registry }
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
