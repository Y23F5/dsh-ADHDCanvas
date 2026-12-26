import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { Link, Point } from '../core/graph.ts'
import type { TurnId } from '../core/turn.ts'
import type { Host, SessionId } from './contract.ts'

export type OpenRequest = { session: SessionId; turn?: TurnId }

export function createCanvas(host: Host) {
  const links = createSnapshotStore<Link[]>([], { persist: { name: 'adhdcanvas.links' } })
  const requested = createSnapshotStore<OpenRequest | undefined>(undefined)
  const submitted = new Map<string, { text: string; after: number }>()
  const drafts = new Map<string, string>()

  function rootOf(id: string): SessionId {
    return (links.getSnapshot().find(link => link.session === id)?.root ?? id) as SessionId
  }

  function remember(link: Link) {
    links.set(links.getSnapshot().concat(link))
  }

  function createInWorkspace(source?: SessionId) {
    const space = host.workspaces.list.getSnapshot().items.find(w => source && w.sessionIds.includes(source))
    return host.sessions.create(space ? { workspaceId: space.workspaceId } : {
      cwd: source ? host.sessions.list.getSnapshot().byId[source]?.cwd : undefined,
    })
  }

  return { host, links, requested, drafts, submitted, rootOf, remember, createInWorkspace }
}

export type Canvas = ReturnType<typeof createCanvas>

export function boardPreferences(id: string) {
  return createSnapshotStore<{ positions: Record<TurnId, Point>; selected?: TurnId }>(
    { positions: {} }, { persist: { name: 'adhdcanvas.board.' + id } })
}
