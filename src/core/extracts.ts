import { pathTo, type Card } from './graph.ts'
import { locator, sameAnchor, type Anchor, type Mark } from './quote.ts'

export type Destination = { turn: string; anchor: Anchor }
export type Evidence = { turn: string; call: string; name: string; excerpt?: string }
export type Extract = {
  id: string
  source: Destination
  markdown?: string
  question: string
  model?: string
  version: 'original' | 'revised'
  sourceEnd?: number
  reviewId?: string
  targets: Destination[]
  evidence: Evidence[]
}

export function sameDestination(a: Destination, b: Destination): boolean {
  return a.turn === b.turn && sameAnchor(a.anchor, b.anchor)
}

export function destinations(cards: Map<string, Card>, sourceId: string,
  notes: { from?: string; quote?: Anchor }[], marks: Record<string, Mark[]>, root?: string): Destination[] {
  const path = pathTo(cards, sourceId)
  const start = path.findIndex(card => card.turn.id === root)
  const articles = new Map<string, Anchor | undefined>()
  // A quote belongs to its parent answer. Ordinary conversation history is not a reading list.
  for (let i = path.length - 2; i >= Math.max(0, start); i--) {
    const turn = path[i]!.turn.id
    const quote = path[i + 1]!.quote
    if (quote || i === start || i === path.length - 2) articles.set(turn, quote)
  }
  const pending = new Map<string, Anchor[]>()
  for (const { from, quote } of notes) {
    if (!from || !quote || !articles.has(from)) continue
    const list = pending.get(from) ?? []
    list.push(quote)
    pending.set(from, list)
  }
  const order = [...articles]
  if (start >= 0) order.reverse()
  const result: Destination[] = []
  for (const [turn, departure] of order) {
    const anchors: Anchor[] = []
    for (const child of cards.get(turn)!.children) {
      const quote = cards.get(child)?.quote
      if (quote) anchors.push(quote)
    }
    anchors.push(...(pending.get(turn) ?? []))
    for (const mark of marks[turn] ?? []) if (mark.underline !== false) anchors.push(mark)
    anchors.sort((a, b) => a.offset - b.offset)
    if (departure) anchors.unshift(departure)
    const seen = new Set<string>()
    for (const anchor of anchors) {
      const key = anchor.offset + ':' + anchor.text
      if (!anchor.text.trim() || seen.has(key)) continue
      seen.add(key)
      result.push({ turn, anchor: locator(anchor) })
    }
  }
  return result
}

export function detach(list: Extract[], id: string, target: Destination): Extract[] {
  return list.flatMap(item => {
    if (item.id !== id) return [item]
    const targets = item.targets.filter(t => !sameDestination(t, target))
    if (targets.length === item.targets.length) return [item]
    return targets.length ? [{ ...item, targets }] : []
  })
}
