import type { Extract } from './extracts.ts'
import type { Card } from './graph.ts'
import { sameAnchor, type Anchor } from './quote.ts'
import type { Note } from '../dsh/data.ts'

export type Passage = {
  anchor?: Anchor
  children: string[]
  waiting: Note[]
  extracts: Extract[]
}

export function passages(card: Card, cards: Map<string, Card>, notes: Note[], extracts: Extract[] = []) {
  const groups: Passage[] = []
  function group(anchor?: Anchor) {
    let g = groups.find(item => anchor && item.anchor ? sameAnchor(item.anchor, anchor) : item.anchor === anchor)
    if (!g) { g = { anchor, children: [], waiting: [], extracts: [] }; groups.push(g) }
    return g
  }
  for (const id of card.children) {
    const child = cards.get(id)
    if (child) group(child.quote).children.push(id)
  }
  for (const note of notes) if (note.from === card.turn.id && note.quote) group(note.quote).waiting.push(note)
  for (const item of extracts) for (const target of item.targets)
    if (target.turn === card.turn.id) group(target.anchor).extracts.push(item)
  return groups.sort((a,b) => (a.anchor?.offset ?? Infinity) - (b.anchor?.offset ?? Infinity))
}

// Opening a leaf after a series of quoted follow-ups should reveal its source article.
export function articleFor(cards: Map<string, Card>, from: Card) {
  if (from.children.some(id => cards.get(id)?.quote)) return from
  let item = from
  for (let n = 0; n < cards.size && item.parent && item.quote; n++) {
    const parent = cards.get(item.parent)
    if (!parent) break
    item = parent
  }
  return item
}
