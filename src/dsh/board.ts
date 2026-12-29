import type { PaperRef } from './paper.ts'
import type { Material } from '../core/materials.ts'
import { createSources } from './integration.ts'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { createReviews } from './reviews.ts'
import { ownerOf, type Link, type Point } from '../core/graph.ts'
import { createStorage } from './storage.ts'
import type { Note } from './data.ts'
export type { Note } from './data.ts'
import { editMark, locator, type Anchor, type Mark } from '../core/quote.ts'
import type { TurnId } from '../core/turn.ts'
import type { Host, SessionId } from './contract.ts'

export type OpenRequest = { material?: string; session: SessionId; turn?: TurnId; draft?: string; seq?: number; locateFrom?: TurnId }
export type Draft = { text: string; notes: string[] }
export type MarkAction = {
  turn: TurnId
  anchor: Anchor
  ask: (mark: Mark) => void
  at?: { x: number; y: number }
}
export type BranchDraft = {
  id: string
  root: string
  from: TurnId
  quote?: Anchor
  position?: Point
  target?: SessionId
  sending?: boolean
  error?: string
  parked?: string
  materials?: Material[]
  omitCorrection?: boolean
}

export function createCanvas(host: Host, panel: MainPanelId) {
  const storage = createStorage()
  const { links, marks } = storage
  const branches = createSnapshotStore<BranchDraft[]>([])
  const excerpt = createSnapshotStore<{turn:string; text:string; items:PaperRef[]} | undefined>(undefined)
  const markAction = createSnapshotStore<MarkAction | undefined>(undefined)
  const requested = createSnapshotStore<OpenRequest | undefined>(undefined)
  const submitted = new Map<string, { text: string; after: number }>()
  const sending = new Set<TurnId>()
  const drafts = new Map<string, Draft>()
  const baskets = new Map<string, Material[]>()

  function open(request: OpenRequest) {
    requested.set(request)
    host.layout.selectPanel(panel)
  }

  function rootOf(id: string): SessionId {
    return (links.getSnapshot().find(link => link.session === id)?.root ?? id) as SessionId
  }

  function changeMark(id: TurnId, anchor: Anchor, change: Parameters<typeof editMark>[2]) {
    const map = marks.getSnapshot()
    const list = map[id] ?? []
    const next = { ...map, [id]: editMark(list, anchor, change) }
    if (!next[id]?.length) delete next[id]
    marks.set(next)
    storage.save({ kind: 'marks', id, value: next[id] ?? [] })
  }

  function branch(root: string, from: TurnId, quote?: Mark, draft?: Draft) {
    const id = 'draft-' + crypto.randomUUID()
    const notes = new Set(draft?.notes)
    if (quote?.note) notes.add(quote.note)
    drafts.set(id, { text: draft?.text ?? '', notes: [...notes] })
    branches.set([...branches.getSnapshot(), { id, root, from, quote: quote && locator(quote) }])
    return id
  }

  function park(turn: TurnId, quote: Mark) {
    const session = ownerOf(turn) as SessionId
    const store = storage.board(rootOf(session))
    const p = store.getSnapshot()
    const note: Note = { id:'note-' + crypto.randomUUID(), from:turn, quote: locator(quote), text:quote.note ?? '' }
    const seq = host.sessions.binding(session) && host.uiConversation.binding(session).target('chat').getSnapshot()?.timeline.turns.get(Number(turn.slice(turn.lastIndexOf(':')+1)))?.start?.seq
    const history = seq === undefined ? p.history : { ...p.history, [session]:Math.min(seq,p.history?.[session] ?? Infinity) }
    store.set({ ...p, history, notes:[...(p.notes ?? []),note] })
  }

  function updateBranch(id: string, patch: Partial<Omit<BranchDraft, 'id' | 'root' | 'from'>>) {
    branches.set(branches.getSnapshot().map(d => d.id === id ? { ...d, ...patch } : d))
  }

  function closeBranch(id: string) {
    drafts.delete(id)
    branches.set(branches.getSnapshot().filter(d => d.id !== id))
  }

  function remember(item: Omit<Link, 'created'>) {
    const current = links.getSnapshot()
    const link = { ...item, created: Math.max(Date.now(), (current.at(-1)?.created ?? 0) + 1) }
    links.set(current.concat(link))
    storage.save({ kind: 'link', id: link.session, value: link })
  }

  function createInWorkspace(source?: SessionId) {
    const space = host.workspaces.list.getSnapshot().items.find(w => source && w.sessionIds.includes(source))
    return host.sessions.create(space ? { workspaceId: space.workspaceId } : {
      cwd: source ? host.sessions.list.getSnapshot().byId[source]?.cwd : undefined,
    })
  }

  async function startWithNote(turn: TurnId, note: string) {
    const session = await createInWorkspace(rootOf(ownerOf(turn)))
    drafts.set(session, { text: '', notes: [note] })
    open({ session })
  }

  return { host, storage, sources: createSources(), park, reviews: createReviews(host, storage), links, marks, changeMark, markAction, excerpt, requested, open, drafts, baskets, startWithNote,
    branches, branch, updateBranch, closeBranch, submitted, sending, rootOf, remember, createInWorkspace }
}

export type Canvas = ReturnType<typeof createCanvas>
