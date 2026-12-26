import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createReviews } from './reviews.ts'
import type { Link, Point, Sizes } from '../core/graph.ts'
import type { Anchor } from '../core/quote.ts'
import type { TurnId } from '../core/turn.ts'
import type { Host, SessionId } from './contract.ts'

export type OpenRequest = { session: SessionId; turn?: TurnId; quote?: Anchor; seq?: number }

export function createCanvas(host: Host) {
  const links = createSnapshotStore<Link[]>([], { persist: { name: 'adhdcanvas.links' } })
  const marks = createSnapshotStore<Record<TurnId, Anchor[]>>({}, { persist: { name: 'adhdcanvas.marks' } })
  const quotes = createSnapshotStore<Record<TurnId, Anchor>>({})
  const requested = createSnapshotStore<OpenRequest | undefined>(undefined)
  const submitted = new Map<string, { text: string; after: number }>()
  const drafts = new Map<string, string>()

  function rootOf(id: string): SessionId {
    return (links.getSnapshot().find(link => link.session === id)?.root ?? id) as SessionId
  }

  function toggleMark(id: TurnId, anchor: Anchor) {
    const map = marks.getSnapshot()
    const list = map[id] ?? []
    const others = list.filter(m => m.offset !== anchor.offset || m.text !== anchor.text)
    const next = { ...map, [id]: others.length === list.length ? list.concat(anchor) : others }
    if (!next[id]?.length) delete next[id]
    marks.set(next)
  }

  function quote(id: TurnId, anchor?: Anchor) {
    const next = { ...quotes.getSnapshot() }
    if (anchor) next[id] = anchor
    else delete next[id]
    quotes.set(next)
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

  return { host, reviews: createReviews(host), links, marks, quotes, toggleMark, quote, requested, drafts, submitted, rootOf, remember, createInWorkspace }
}

export type Canvas = ReturnType<typeof createCanvas>

export type Note = { id: string; from?: TurnId; text: string }

export type Preferences = {
  notes?: Note[]
  positions: Record<TurnId, Point>
  selected?: TurnId
  history?: Record<string, number>
  folded?: TurnId[]
  pins?: TurnId[]
  sizes?: Sizes
}

export function boardPreferences(id: string) {
  return createSnapshotStore<Preferences>(
    { positions: {} }, { persist: { name: 'adhdcanvas.board.' + id } })
}
