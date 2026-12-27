import { ownerOf, type Link } from './graph.ts'
import type { Anchor, Mark } from './quote.ts'
import type { Extract } from './extracts.ts'
import type { Note, Preferences } from '../dsh/data.ts'

export type ChatAnchor = {
  id: string
  turn: string
  anchor: Anchor
  mark?: Mark
  continuation?: boolean
  forks: Link[]
  waiting: Note[]
  extracts: Extract[]
}

// The first follow-up remains in the source session. Later branches have their own
// session and a cut. Both are locators, so drawing the gutter needs no chat feeds.
export function chatAnchors(root: string, links: Link[], prefs: Preferences, marks: Record<string,Mark[]>) {
  const lanes = new Set([root, ...links.map(l => l.session)])
  const entries = new Map<string, ChatAnchor>()
  function at(turn:string, anchor:Anchor) {
    const id = turn + ':' + anchor.offset + ':' + anchor.text
    let entry = entries.get(id)
    if (!entry) {
      entry = { id, turn, anchor, forks:[], waiting:[], extracts:[] }
      entries.set(id,entry)
    }
    return entry
  }
  for (const [turn,list] of Object.entries(marks)) {
    if (lanes.has(ownerOf(turn))) for (const mark of list) at(turn,mark).mark = mark
  }
  for (const [turn,anchor] of Object.entries(prefs.quotes ?? {})) at(turn,anchor).continuation = true
  for (const link of links) if (link.quote && !link.version) at(link.from,link.quote).forks.push(link)
  for (const note of prefs.notes ?? []) if (note.from && note.quote) at(note.from,note.quote).waiting.push(note)
  for (const item of prefs.extracts ?? []) for (const target of item.targets) at(target.turn,target.anchor).extracts.push(item)
  const byTurn = new Map<string, ChatAnchor[]>()
  for (const entry of entries.values()) {
    const list = byTurn.get(entry.turn) ?? []
    list.push(entry)
    byTurn.set(entry.turn,list)
  }
  return byTurn
}

export function sourceSession(session:string, seq:number|undefined, links:Link[]) {
  let owner = session
  for (let i=links.length-1; i>=0 && seq!==undefined; i--) {
    const link = links[i]!
    if (link.session===owner && seq<=link.cut) owner=ownerOf(link.from)
  }
  return owner
}
