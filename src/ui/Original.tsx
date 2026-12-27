import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Card } from '../core/graph.ts'
import { passages, type Passage } from '../core/reading.ts'
import type { Anchor } from '../core/quote.ts'
import type { Canvas, Note } from '../dsh/board.ts'
import { Answer, type AskBranch } from './Answer.tsx'
import { ActivityLog } from './ActivityLog.tsx'
import { markText, rangeIn } from './ranges.ts'

type Props = {
  canvas: Canvas
  cards: Map<string, Card>
  captions: Map<string, string>
  article: Card
  notes: Note[]
  ask: AskBranch
  readNode: (id: string, anchor?: Anchor) => void
  askNote: (note: Note) => void
  revised: Record<string, { revised?: string }>
  back: () => void
}

// Space for the annotations lives in the document flow. Their text lives outside
// the Markdown subtree so that DSH's selection offsets stay intact.
function useMargins(ref: RefObject<HTMLDivElement | null>, groups: Passage[], answer: string) {
  useLayoutEffect(() => {
    const host = ref.current
    const root = host?.querySelector<HTMLElement>(':scope > .ac-answer > [data-ac-answer]')
    const markdown = root?.firstElementChild
    if (!host || !root || !markdown || !groups.length) return
    const boxes = host.querySelectorAll<HTMLElement>(':scope > .ac-passage')
    const slots = new Map<Element,{ spacer: HTMLElement; boxes: HTMLElement[] }>()
    const anchors: Anchor[] = []
    for (const [i, group] of groups.entries()) {
      const box = boxes[i]
      if (!box || !group.anchor) continue
      const end = rangeIn(root, group.anchor)?.endContainer
      let block = end?.parentElement
      while (block && block !== markdown && block.parentElement !== markdown) block = block.parentElement
      if (!block || block === markdown) { box.dataset.missing = 'true'; continue }
      anchors.push(group.anchor)
      let slot = slots.get(block)
      if (!slot) {
        const spacer = document.createElement('div')
        spacer.setAttribute('aria-hidden', 'true')
        block.after(spacer)
        slot = { spacer, boxes: [] }
        slots.set(block, slot)
      }
      box.dataset.inline = 'true'
      slot.boxes.push(box)
    }
    function position() {
      for (const { spacer, boxes } of slots.values()) {
        let height = 0
        for (const box of boxes) {
          const top = spacer.getBoundingClientRect().top - host!.getBoundingClientRect().top + height
          box.style.top = top + 'px'
          height += box.offsetHeight
        }
        if (spacer.offsetHeight !== height) spacer.style.height = height + 'px'
      }
    }
    const observer = new ResizeObserver(position)
    observer.observe(markdown)
    boxes.forEach(b => observer.observe(b))
    position()
    const clear = markText(root, anchors, 'adhdcanvas-asked')
    return () => {
      observer.disconnect()
      clear?.()
      for (const {spacer} of slots.values()) spacer.remove()
      boxes.forEach(b => { delete b.dataset.inline; delete b.dataset.missing; b.style.removeProperty('top') })
    }
  },[ref,groups,answer])
}

function Question({ page, card }: { page: Props; card: Card }) {
  const [open, show] = useState(false)
  const { turn } = card
  return <div className="ac-thread">
    <button className="ac-thread-q" aria-expanded={open} onClick={() => show(!open)}>
      <span aria-hidden="true">›</span><b>{page.captions.get(turn.id)}</b>
      {!!card.children.length && <small>{card.children.length} 条后续</small>}
    </button>
    {open && <div className="ac-thread-answer">
      <ActivityLog steps={turn.activity} />
      <Article card={card} page={page} />
      <Button size="sm" onClick={() => page.readNode(turn.id)}>在画布中定位 ↗</Button>
    </div>}
  </div>
}

function Section({ page, group, card }: { page: Props; group: Passage; card: Card }) {
  return <section className="ac-passage">
    <div className="ac-passage-box">
      <div className="ac-passage-heading">
        {group.anchor ? <button title={group.anchor.text} onClick={() => page.readNode(card.turn.id,group.anchor)}>“{group.anchor.text}”</button>
          : <span>整轮追问</span>}
        <small className="ac-not-found">原句已变化</small>
      </div>
      {group.children.map(id => <Question key={id} page={page} card={page.cards.get(id)!} />)}
      {group.waiting.map(note => <button key={note.id} className="ac-thread-q" onClick={() => page.askNote(note)}>
        <small>待问</small><b>{note.text || '从这句继续提问'}</b>
      </button>)}
    </div>
  </section>
}

function Article({ page, card }: { page: Props; card: Card }) {
  const { turn } = card
  const host = useRef<HTMLDivElement>(null)
  const groups = useMemo(() => passages(card,page.cards,page.notes),[card,page.cards,page.notes])
  const revised = page.revised[turn.id]?.revised
  const shown = revised ? { ...turn, answer: revised } : turn
  useMargins(host, groups, shown.answer)
  return <div ref={host} className="ac-article" data-article={turn.id}>
    {revised && <small className="ac-subtle">核实修订版</small>}
    <Answer canvas={page.canvas} turn={shown} onAsk={page.ask} />
    {turn.error && <p role="alert">{turn.error}</p>}
    {groups.map(group => <Section page={page} group={group} card={card}
      key={group.anchor ? group.anchor.offset + ':' + group.anchor.text : 'whole'} />)}
  </div>
}

export function Original(page: Props) {
  const { article, captions } = page
  return <section className="ac-original" aria-label="按原文阅读">
    <nav className="ac-original-bar">
      <Button size="sm" onClick={page.back}>‹ 画布</Button>
      <span className="ac-separator" /><strong>按原文阅读</strong>
      <span className="ac-subtle">第 {article.turn.number} 轮</span>
    </nav>
    <div key={article.turn.id} className="ac-document">
      <div className="ac-paper">
        <h2>{captions.get(article.turn.id)}</h2>
        <ActivityLog steps={article.turn.activity} />
        <Article page={page} card={article} />
      </div>
    </div>
  </section>
}
