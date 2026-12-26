import type { Anchor } from './quote.ts'
import type { Turn, TurnId } from './turn.ts'

export type Point = { x: number; y: number }
export type Link = {
  root: string
  session: string
  from: TurnId
  cut: number
  version?: boolean
  quote?: Anchor
}
export type Card = {
  turn: Turn
  parent?: TurnId
  branch: boolean
  quote?: Anchor
  position: Point
  children: TurnId[]
  versions: TurnId[]
}

export const cardSize = { width: 272, height: 148 }
export const step = { x: cardSize.width + 70, y: cardSize.height + 54 }

export function layout(root: string, links: Link[], threads: Map<string, Turn[]>) {
  const cards = new Map<TurnId, Card>()
  const nextColumn = new Map<TurnId, number>()
  let row = 0
  // Links are recorded in creation order. A new fork takes a new lane and leaves earlier lanes in place.
  function append(session: string, link?: Link) {
    const from = link?.from
    const turns = threads.get(session)
    if (!turns?.length) return
    const original = link?.version && from ? cards.get(from) : undefined
    let parent = link?.version ? original?.parent : from
    let column = parent ? nextColumn.get(parent) ?? 0 : 0
    for (const turn of turns) {
      const position = { x: column * step.x, y: row * step.y }
      const first = turn === turns[0]
      const branch = !!link && first
      const versions = first && original ? original.versions : []
      versions.push(turn.id)
      cards.set(turn.id, { turn, parent, branch, quote: branch ? link?.quote : undefined,
        position, children: [], versions })
      nextColumn.set(turn.id, ++column)
      parent = turn.id
    }
    row++
  }
  append(root)
  for (const link of links) append(link.session, link)
  for (const card of cards.values()) if (card.parent) cards.get(card.parent)?.children.push(card.turn.id)
  return cards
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
