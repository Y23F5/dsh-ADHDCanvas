import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ReadingRow } from './ReadingRow.tsx'
import { Returned } from './Carry.tsx'
import type { Extract, Destination } from '../core/extracts.ts'
import type { Card } from '../core/graph.ts'
import { passages, type Passage } from '../core/reading.ts'
import type { Review } from '../dsh/reviews.ts'
import type { Anchor } from '../core/quote.ts'
import type { Canvas, Note } from '../dsh/board.ts'
import { Answer, type AskBranch } from './Answer.tsx'
import { ActivityLog } from './ActivityLog.tsx'
import { markText, rangeIn, reveal } from './ranges.ts'

type Props = {
  canvas: Canvas
  cards: Map<string, Card>
  captions: Map<string, string>
  article: Card
  notes: Note[]
  ask: AskBranch
  locate: (id:string) => void
  readNode: (id: string, anchor?: Anchor, version?:Extract['version']) => void
  extracts: Extract[]
  detach: (id:string,dest:Destination)=>void
  jump?:Destination
  askNote: (note: Note) => void
  revised: Record<string, Review>
  changeArticle: (id:string) => void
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
      // Keep the quote visible when a paragraph has multiple different anchors.
      if (slot.boxes.length > 1) for (const line of slot.boxes) line.dataset.shared = 'true'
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
      boxes.forEach(b => { delete b.dataset.inline; delete b.dataset.shared; delete b.dataset.missing; b.style.removeProperty('top') })
    }
  },[ref,groups,answer])
}

function Question({ page, card }: { page: Props; card: Card }) {
  const { turn } = card
  const locate = () => page.locate(turn.id)
  return <ReadingRow title={page.captions.get(turn.id) ?? '继续对话'} locate={locate}
    hint={card.children.length ? card.children.length + ' 条后续' : undefined}>
    <ActivityLog steps={turn.activity} />
    <Article card={card} page={page} />
    <Button size="sm" onClick={locate}>在画布中定位 ↗</Button>
  </ReadingRow>
}

function Section({ page, group, card, jump }: { page: Props; group: Passage; card: Card; jump?: (anchor:Anchor) => void }) {
  return <section className="ac-passage">
    <div className="ac-passage-box">
      <div className="ac-passage-heading">
        {group.anchor ? <button title={group.anchor.text} onClick={() => jump ? jump(group.anchor!) : page.readNode(card.turn.id,group.anchor)}>“{group.anchor.text}”</button>
          : <span>整轮追问</span>}
        <small className="ac-not-found">原句已变化</small>
      </div>
      {group.extracts.map(item => <Returned key={item.id} item={item} cards={page.cards} revised={page.revised}
        open={page.readNode} locate={page.locate} detach={() => page.detach(item.id,{turn:card.turn.id,anchor:group.anchor!})} />)}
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
  const groups = useMemo(() => passages(card,page.cards,page.notes,page.extracts),[card,page.cards,page.notes,page.extracts])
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
  const { article, captions, cards } = page
  const [only, filter] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const [jump, go] = useState<Anchor>()
  const groups = passages(article, cards, page.notes, page.extracts)
  const choices = [...cards.values()].filter(c => c === article || c.children.some(id => cards.get(id)?.quote)
    || page.notes.some(n => n.from === c.turn.id) || page.extracts.some(e=>e.targets.some(t=>t.turn===c.turn.id)))
  useLayoutEffect(() => {
    const root = area.current?.querySelector<HTMLElement>('.ac-article > .ac-answer > [data-ac-answer]')
    if (!root || only || !jump || !reveal(root, jump)) return
    return markText(root,[jump],'adhdcanvas-focus')
  },[only, jump, article.turn.id])
  useLayoutEffect(() => {
    if (page.jump && page.jump.turn === article.turn.id) {
      filter(false)
      go(page.jump.anchor)
    }
  },[page.jump,article.turn.id])
  const find = (anchor: Anchor) => { filter(false); go({ ...anchor }) }
  return <section className="ac-original" aria-label="按原文阅读">
    <nav className="ac-original-bar">
      <Button size="sm" onClick={page.back}>‹ 画布</Button>
      <span className="ac-separator" /><strong>按原文阅读</strong>
      <select className="ac-article-select" aria-label="选择原文" value={article.turn.id}
        onChange={e => { go(undefined); page.changeArticle(e.target.value) }}>
        {choices.map(c => <option key={c.turn.id} value={c.turn.id}>
          第 {c.turn.number} 轮 · {captions.get(c.turn.id)?.slice(0, 56)}
        </option>)}
      </select>
      <button className="ac-only" aria-pressed={only} onClick={() => { go(undefined); filter(!only) }}>
        {only ? '显示完整原文' : '只看我问过的地方'}
      </button>
    </nav>
    <div ref={area} hidden={only} key={article.turn.id} className="ac-document">
      <div className="ac-paper">
        <h2>{captions.get(article.turn.id)}</h2>
        <ActivityLog steps={article.turn.activity} />
        <Article page={page} card={article} />
      </div>
    </div>
    {only && <div key={'focus:' + article.turn.id} className="ac-document ac-questions">
      <div className="ac-paper">
        <h2>{captions.get(article.turn.id)}</h2>
        {!groups.length && <p className="ac-subtle">这篇回答还没有追问。选中原文可以直接提问或稍后研究。</p>}
        {groups.map(group => <Section key={group.anchor ? group.anchor.offset + ':' + group.anchor.text : 'whole'} page={page} card={article} group={group} jump={find} />)}
      </div>
    </div>}
  </section>
}
