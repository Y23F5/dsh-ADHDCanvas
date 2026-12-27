import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { IconCloseOutlineRegular, IconPinOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { preview, type Turn } from '../core/turn.ts'
import type { Card } from '../core/graph.ts'
import type { Passage } from '../core/reading.ts'
import { sameAnchor, type Anchor, type Mark } from '../core/quote.ts'
import type { Canvas } from '../dsh/board.ts'
import type { Review } from '../dsh/reviews.ts'
import { markText, rangeIn, reveal } from './ranges.ts'
import type { AskBranch } from './Answer.tsx'

type Props = {
  host: RefObject<HTMLDivElement | null>
  canvas: Canvas
  turn: Turn
  groups: Passage[]
  cards: Map<string, Card>
  captions: Map<string, string>
  revised: Record<string, Review>
  jump?: Anchor
  ask: AskBranch
  locate: (id:string) => void
  section: (group:Passage, margin:boolean, missing:boolean) => ReactNode
}
type Entry = { key:string; anchor:Anchor; group?:Passage; mark?:Mark }
type Spot = { key:string; x:number; y:number; bottom:number; top:number; right:number; line:number }
const empty: Mark[] = []
const keyOf = (a:Anchor) => a.offset + ':' + a.text
const count = (entry:Entry) => entry.group?.children.length ?? 0

function entriesFor(groups:Passage[], marks:Mark[]) {
  const list = new Map<string,Entry>()
  for (const group of groups) if (group.anchor) {
    const key = keyOf(group.anchor)
    list.set(key,{ key, anchor:group.anchor, group })
  }
  for (const mark of marks) {
    const key = keyOf(mark)
    list.set(key,{ key, anchor:mark, group:list.get(key)?.group, mark })
  }
  return [...list.values()].sort((a,b) => a.anchor.offset-b.anchor.offset)
}

// Geometry stays outside Markdown. Hit testing and highlights share its exact text offsets.
export function ReadingMargin({host, canvas, turn, groups, cards, captions, revised, jump, ask, locate, section}:Props) {
  const marks = useSyncExternalStore(canvas.marks.subscribe,canvas.marks.getSnapshot)[turn.id] ?? empty
  const entries = useMemo(()=>entriesFor(groups,marks),[groups,marks])
  const [spots, setSpots] = useState<Spot[]>([])
  const [pinned,pin] = useState<string>()
  const [hovered,hover] = useState<string>()
  const [stage, mount] = useState<HTMLElement>()
  const [wide, setWide] = useState(false)
  const timer = useRef<number>(undefined)
  const current = pinned ?? hovered
  const entry = entries.find(e=>e.key===current)
  const spot = spots.find(s=>s.key===current)
  const group = entry?.group
  const first = group?.children[0]
  const carried = group?.extracts[0]
  const target = first ?? carried?.source.turn
  const question = first ? captions.get(first) : carried?.question ?? group?.waiting[0]?.text
  const summary = first ? revised[first]?.revised ?? cards.get(first)?.turn.answer : carried?.source.anchor.text
  function cancel() { window.clearTimeout(timer.current) }
  function peek(key?:string) {
    cancel()
    if (pinned) return
    timer.current = window.setTimeout(()=>hover(key),key ? 155 : 210)
  }
  function close() { cancel(); pin(undefined); hover(undefined) }
  function fix(key:string) {
    cancel()
    hover(undefined)
    pin(key)
  }
  function open(key:string) {
    if (pinned === key && target && cards.has(target)) locate(target)
    else fix(key)
  }
  const actions = useRef({open,peek,close})
  useLayoutEffect(()=>{ actions.current = {open,peek,close} })
  useEffect(()=>cancel,[])
  useLayoutEffect(()=>{
    if (!jump) return
    const entry = entries.find(item=>sameAnchor(item.anchor,jump))
    if (entry) fix(entry.key)
  },[jump])
  useLayoutEffect(()=>{
    if (current && !entry) close()
  },[entry,current])

  useEffect(()=>{
    const el = host.current
    const root = el?.querySelector<HTMLElement>(':scope > .ac-answer > [data-ac-answer]')
    const scroller = el?.closest<HTMLElement>('.ac-reading')
    const stage = scroller?.parentElement
    if (!el || !root || !scroller || !stage) return
    mount(stage)
    const mapped = entries.flatMap(item=>{
      const range = rangeIn(root,item.anchor)
      return range ? [{ ...item, range }] : []
    })
    const clear = markText(root,mapped.filter(m=>m.group).map(m=>m.anchor),'adhdcanvas-asked')
    let hits: {key:string; rect:DOMRect}[] = []
    let frame = 0
    function measure() {
      frame = 0
      if (!stage!.clientWidth) return
      const box = stage!.getBoundingClientRect()
      const paper = el!.getBoundingClientRect()
      const side = box.right-paper.right
      setWide(side >= 295)
      hits = []
      let previous = -Infinity
      const points:Spot[] = []
      for (const {key,range} of mapped) {
        const parts = [...range.getClientRects()].filter(r=>r.width > 0 && r.height > 0)
        for (const rect of parts) hits.push({key,rect})
        const r = parts[0]
        if (!r) continue
        const middle = (r.top+r.bottom)/2
        const line = Math.max(previous+24, middle-paper.top)
        previous = line
        points.push({key,line,x:r.left-box.left,y:middle-box.top,top:r.top-box.top,
          bottom:r.bottom-box.top,right:paper.right-box.left})
      }
      setSpots(points)
    }
    function schedule() { if (!frame) frame=requestAnimationFrame(measure) }
    function hit(event:MouseEvent) {
      if (event.buttons || !window.getSelection()?.isCollapsed ||
        (event.target as Element).closest('a,button,textarea,input,[contenteditable=true]')) return
      return hits.filter(({rect:r})=>event.clientX>=r.left && event.clientX<r.right &&
        event.clientY>=r.top && event.clientY<r.bottom).sort((a,b)=>a.rect.width-b.rect.width)[0]?.key
    }
    let last:string|undefined
    function move(e:PointerEvent) {
      const key = hit(e)
      if (last===key) return
      last=key
      root!.style.cursor = key ? 'pointer' : ''
      actions.current.peek(key)
    }
    function leave() { last=undefined; root!.style.cursor=''; actions.current.peek() }
    function hidePreview() { cancel(); hover(undefined) }
    function click(e:MouseEvent) {
      const key = hit(e)
      if (!key) return
      e.preventDefault()
      actions.current.open(key)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(stage)
    observer.observe(el)
    observer.observe(root)
    observer.observe(scroller.querySelector('.ac-paper')!)
    scroller.addEventListener('scroll',schedule,true)
    root.addEventListener('pointerdown',hidePreview)
    root.addEventListener('pointermove',move)
    root.addEventListener('pointerleave',leave)
    root.addEventListener('click',click,true)
    measure()
    return ()=>{
      cancelAnimationFrame(frame)
      observer.disconnect()
      clear?.()
      root.style.cursor=''
      scroller.removeEventListener('scroll',schedule,true)
      root.removeEventListener('pointerdown',hidePreview)
      root.removeEventListener('pointermove',move)
      root.removeEventListener('pointerleave',leave)
      root.removeEventListener('click',click,true)
    }
  },[host,entries,turn.answer])
  useLayoutEffect(()=>{
    const root = host.current?.querySelector<HTMLElement>(':scope > .ac-answer > [data-ac-answer]')
    if (entry && root) return markText(root,[entry.anchor],'adhdcanvas-active')
  },[host,entry,turn.answer])
  useEffect(()=>{
    if (!stage || !current) return
    function escape(e:KeyboardEvent) {
      if (e.key==='Escape' && !stage!.closest('[inert]') && !stage!.hidden && !document.querySelector('[role=dialog]'))
        actions.current.close()
    }
    function outside(e:PointerEvent) {
      if (!(e.target instanceof Element) || e.target.closest('.ac-sidenote,.ac-margin-anchor,.ac-popup')) return
      if (stage!.contains(e.target) && !e.target.closest('[data-ac-answer]')) actions.current.close()
    }
    document.addEventListener('keydown',escape)
    stage.addEventListener('pointerdown',outside)
    return ()=>{
      document.removeEventListener('keydown',escape)
      stage.removeEventListener('pointerdown',outside)
    }
  },[stage,current])
  const body = () => host.current?.querySelector<HTMLElement>(':scope > .ac-answer > [data-ac-answer]')
  const byKey = new Map(spots.map(s=>[s.key,s]))
  const visible = !!stage && !!spot && spot.y>=0 && spot.y<stage.clientHeight
  return <>
    {groups.map(g=>!g.anchor || (stage && !byKey.has(keyOf(g.anchor)))
      ? <Fragment key={g.anchor ? keyOf(g.anchor) : 'whole'}>{section(g,false,!!g.anchor)}</Fragment> : null)}
    {entries.map(e=>{
      const pos=byKey.get(e.key)
      if (!pos) return null
      const n=count(e)
      const kind=n ? n+' 条追问' : e.group?.waiting.length ? '待问' : e.group ? '带回的解释' : '划线和备注'
      return <button className="ac-margin-anchor" key={e.key} style={{top:pos.line}}
        aria-label={e.anchor.text.slice(0,48)+' · '+kind} aria-expanded={pinned===e.key}
        data-current={current===e.key || undefined} onPointerEnter={()=>peek(e.key)}
        onPointerLeave={()=>peek()} onClick={()=>open(e.key)}>
        <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M4 3.5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4.5 3v-3H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z" strokeLinejoin="round"/>
        </svg>{n || (e.group?.waiting.length ? '·' : '')}
      </button>
    })}
    {stage && spot && entry && createPortal(
      <aside key={entry.key} className="ac-sidenote" aria-label={pinned ? '右侧批注' : '悬浮预览'}
        data-pinned={!!pinned} data-side={!!pinned && wide} hidden={!visible && !pinned}
        style={notePosition(stage,spot,!!pinned,wide)}
        onPointerEnter={cancel} onPointerLeave={()=>peek()}>
        <header>
          <button className="ac-note-quote" title={entry.anchor.text} onClick={()=>{
            if (!pinned) return fix(entry.key)
            const root=body()
            if (root) reveal(root,entry.anchor)
          }}>{entry.anchor.text}</button>
          {!pinned && <button className="ac-note-icon" title="固定批注" aria-label="固定批注" onClick={()=>fix(entry.key)}><IconPinOutlineRegular size={15}/></button>}
          <button className="ac-note-icon" aria-label="关闭批注" onClick={close}><IconCloseOutlineRegular size={15}/></button>
        </header>
        {!pinned ? <button className="ac-preview-copy" onClick={()=>fix(entry.key)}>
          {question && <strong>{question}</strong>}
          <span>{preview(summary || entry.mark?.note || (entry.group?.waiting.length ? '待问' : '查看划线'))}</span>
        </button> : <>
          <div className="ac-document ac-note-body">
            {entry.mark?.note && <div className="ac-note-copy">{entry.mark.note}</div>}
            {group && section(group,true,false)}
          </div>
          <footer>
            <button onClick={()=>ask(turn.id,entry.mark ?? entry.anchor)}>继续提问</button>
            {!group && <button onClick={()=>canvas.park(turn.id,entry.mark ?? entry.anchor)}>稍后研究</button>}
            <button onClick={()=>canvas.markAction.set({turn:turn.id,anchor:entry.mark ?? entry.anchor,ask:m=>ask(turn.id,m)})}>
              {entry.mark?.note ? '编辑备注' : '备注'}</button>
            <button onClick={()=>canvas.changeMark(turn.id,entry.mark ?? entry.anchor,{underline:!entry.mark || entry.mark.underline===false})}>
              {entry.mark && entry.mark.underline!==false ? '取消划线' : '划线'}</button>
          </footer>
        </>}
      </aside>,stage)}
  </>
}

function notePosition(stage:HTMLElement, spot:Spot, pinned:boolean, wide:boolean) {
  const h=stage.clientHeight, w=stage.clientWidth
  if (pinned && wide) {
    const left=spot.right+48
    const top=Math.max(12,Math.min(spot.y-23,h*.52))
    return {left, width:Math.min(w-left-16,326), top, maxHeight:h-top-12}
  }
  const width=Math.min(w-20,pinned ? 352 : 298)
  const left=Math.max(10,Math.min(spot.x-18,w-width-10))
  const above=spot.y>h*.55
  const top=Math.max(10,Math.min(h-10,spot.bottom+7))
  const bottom=Math.max(10,Math.min(h-10,h-spot.top+7))
  return above ? {left,width,bottom,maxHeight:h-bottom-10}
    : {left,width,top,maxHeight:h-top-10}
}
