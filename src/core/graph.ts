import { withQuote, type Anchor } from './quote.ts'
import type { Turn, TurnId } from './turn.ts'

export type Point = { x: number; y: number }
export type Link = {
  created: number
  root: string
  session: string
  from: TurnId
  sourceSeq?: number
  cut: number
  version?: boolean
  quote?: Anchor
}
export function ownerOf(id: TurnId) {
  return id.slice(0, id.lastIndexOf(':'))
}

// DSH materializes only a recent history window. Include the source of a fork and its first new turn.
export function historyPlan(links: Link[], saved: Record<string, number> = {}, jump?: { session: string; seq?: number }) {
  const earliest = new Map(Object.entries(saved))
  const add = (session: string, seq?: number) => {
    if (seq !== undefined) earliest.set(session, Math.min(seq, earliest.get(session) ?? Infinity))
  }
  for (const link of links) {
    add(ownerOf(link.from), link.sourceSeq)
    add(link.session, link.cut + 1)
  }
  if (jump) add(jump.session, jump.seq)
  return earliest
}

export type Card = {
  turn: Turn
  parent?: TurnId
  branch: boolean
  quote?: Anchor
  children: TurnId[]
  versions: TurnId[]
}

export const cardSize = { width: 272, height: 148 }
export const expandedSize = { width: 408, height: 404 }
export type Size = typeof cardSize
export type Sizes = Record<TurnId, Size>

export function layout(root: string, links: Link[], threads: Map<string, Turn[]>, quotes?: Record<TurnId, Anchor>) {
  const cards = new Map<TurnId, Card>()
  // Links are recorded in creation order. Each fork references a previously materialized turn.
  function append(session: string, link?: Link) {
    const from = link?.from
    const turns = threads.get(session)
    if (!turns?.length) return
    const original = link?.version && from ? cards.get(from) : undefined
    let parent = link?.version ? original?.parent : from
    for (const turn of turns) {
      const first = turn === turns[0]
      const branch = !!link && first
      const versions = first && original ? original.versions : []
      versions.push(turn.id)
      const excerpt = parent && quotes?.[parent]
      const quote = branch ? link?.quote : excerpt && turn.question.startsWith(withQuote('', excerpt)) ? excerpt : undefined
      cards.set(turn.id, { turn, parent, branch, quote,
        children: [], versions })
      parent = turn.id
    }
  }
  append(root)
  for (const link of links) append(link.session, link)
  for (const card of cards.values()) if (card.parent) cards.get(card.parent)?.children.push(card.turn.id)
  return cards
}

export function canFollow(card: Card, links: Link[]) {
  return !card.children.length && !links.some(l => l.from === card.turn.id && !l.version)
}

// Same-session answers arrive after the source. Fork feeds already omit their inherited prefix.
export function draftReply(turns: Turn[], from: TurnId, target: string) {
  if (ownerOf(from) !== target) return turns[0]
  const source = turns.findIndex(t => t.id === from)
  return source < 0 ? undefined : turns[source + 1]
}

export function pathTo(cards: Map<TurnId, Card>, id: TurnId) {
  const path: Card[] = []
  let node = cards.get(id)
  while (node && path.length < cards.size) {
    path.push(node)
    node = node.parent ? cards.get(node.parent) : undefined
  }
  return path.reverse()
}

export type VisibleCard = Card & { position: Point; size: Size; expanded: boolean; folded: boolean; hiddenCount: number; onPath: boolean }

// Each visible subtree gets contiguous rows. Main replies stay on their parent's baseline.
export function projectMap(cards: Map<TurnId, Card>, active: TurnId | undefined, folds: readonly TurnId[], focus: boolean, sizes: Sizes = {}) {
  const path = new Set(active ? pathTo(cards, active).map(c => c.turn.id) : [])
  const hidden = new Set(folds)
  const descendants = new Map<TurnId, number>()
  const roots: Card[] = []
  for (const card of [...cards.values()].reverse()) {
    if (card.parent && cards.has(card.parent)) {
      descendants.set(card.parent, (descendants.get(card.parent) ?? 0) + (descendants.get(card.turn.id) ?? 0) + 1)
    } else roots.push(card)
  }
  const result: VisibleCard[] = []
  const widths: number[] = []
  const heights: number[] = []
  const stack = roots.map(card => ({ card, level: 0, reuse: false }))
  let lane = -1
  while (stack.length) {
    const { card, level, reuse } = stack.pop()!
    const id = card.turn.id
    const onPath = path.has(id)
    if (focus && !onPath && card.parent !== active) continue
    if (!reuse) lane++
    const folded = hidden.has(id) && card.children.length > 0 && (!onPath || active === id)
    result.push({ ...card, folded, onPath, hiddenCount: folded ? descendants.get(id)! : 0,
      position: { x: level, y: lane }, expanded: !!sizes[id], size: sizes[id] ?? cardSize })
    widths[level] = Math.max(widths[level] ?? 0, (sizes[id] ?? cardSize).width)
    heights[lane] = Math.max(heights[lane] ?? 0, (sizes[id] ?? cardSize).height)
    if (folded) continue
    const next = focus ? card.children.filter(k => path.has(k) || id === active) : card.children
    for (let i = next.length - 1; i >= 0; i--) {
      const child = cards.get(next[i]!)
      if (child) stack.push({ card: child, level: level + 1, reuse: i === 0 })
    }
  }
  function offsets(sizes: number[], gap: number) {
    let start = 0
    return sizes.map(size => {
      const center = start + size / 2
      start += size + gap
      return center
    })
  }
  const columns = offsets(widths, 70)
  const rows = offsets(heights, 54)
  for (const { position, size } of result) {
    position.x = columns[position.x]! - size.width / 2
    position.y = rows[position.y]! - size.height / 2
  }
  return result
}

export const noteSize = { width: 290, height: 200 }
export const draftSize = { width: expandedSize.width, height: 270 }
type Box = { id: string; position: Point; width?: number; height?: number }

// Use the same free-space search for annotations and branch editors.
export function placeNotes(cards: Box[], notes: { id: string; from?: string }[], manual: Record<string, Point>, size = noteSize) {
  const sources = new Map(cards.map(card => [card.id, card]))
  const taken = cards.slice()
  const points = new Map<string, Point>()
  for (const { id } of notes) {
    const position = manual[id]
    if (!position) continue
    points.set(id, position)
    taken.push({ id, position, ...size })
  }
  for (const { id, from } of notes) {
    if (points.has(id)) continue
    const source = from && sources.get(from)
    const x = source ? source.position.x + (source.width ?? cardSize.width) + 70 : 0
    let y = source ? source.position.y + ((source.height ?? cardSize.height) - size.height) / 2 : 0
    const column = taken.filter(item => item.position.x + (item.width ?? cardSize.width) + 24 > x &&
      item.position.x < x + size.width + 24)
    for (const item of column.sort((a, b) => a.position.y - b.position.y)) {
      if (y + size.height + 32 <= item.position.y) break
      y = Math.max(y, item.position.y + (item.height ?? cardSize.height) + 32)
    }
    const position = { x, y }
    taken.push({ id, position, ...size })
    points.set(id, position)
  }
  return points
}
