import type { SessionId } from '../dsh/contract.ts'
import type { Canvas } from '../dsh/board.ts'
import { turnId } from '../core/turn.ts'
import { sourceSession, type ChatAnchor } from '../core/chatMargin.ts'
import { paint, rangeIn } from './ranges.ts'

export type ChatSpot = {
  entry: ChatAnchor
  root: HTMLElement
  range: Range
  seq?: number
  left: number
  top: number
  bottom: number
  y: number
  badgeY: number
  right: number
  visible: boolean
}
export type Frame = { spots:ChatSpot[]; width:number; height:number; dockWidth:number }
type Actions = { peek:(key?:string)=>void; open:(key:string)=>void; hidePreview:()=>void }

// A single overlay per chat occurrence. DSH may replace message seats when it folds
// history or when the final Markdown replaces the streaming version.
export function observeChat(content:HTMLElement, canvas:Canvas, session:SessionId, index:Map<string,ChatAnchor[]>,
  actions:{current:Actions}, update:(frame:Frame)=>void) {
  const scroller = content.querySelector<HTMLElement>('[data-conversation-scroll]')
  if (!scroller) return
  const composer = content.querySelector<HTMLElement>('[data-composer-seat]')
  const links = canvas.links.getSnapshot()
  const resize = new ResizeObserver(()=>schedule())
  let frame = 0
  let dirty = true
  let clear = () => {}
  let spots:ChatSpot[] = []
  let hits:{key:string; root:HTMLElement; rect:DOMRect}[] = []
  let over:HTMLElement|undefined, last:string|undefined

  const bind = () => {
    dirty = false
    clear()
    spots = []
    resize.disconnect()
    resize.observe(content)
    resize.observe(scroller)
    const panel = content.querySelector<HTMLElement>('[data-session-panel]')
    if (panel) resize.observe(panel)
    if (composer) resize.observe(composer)
    const flow = scroller.querySelector<HTMLElement>('[data-chat-flow]')
    if (!flow) return
    resize.observe(flow)
    const timeline = canvas.host.uiConversation.binding(session).target('chat').getSnapshot()?.timeline.turns
    const rows = new Map<number,HTMLElement[]>()
    for (const el of flow.querySelectorAll<HTMLElement>('[data-chat-flow-kind="assistant-step"] [data-text-interaction-source]')) {
      const n = Number(el.closest<HTMLElement>('[data-chat-turn]')?.dataset.chatTurn)
      const list = rows.get(n) ?? []
      list.push(el)
      rows.set(n,list)
    }
    for (const [n,roots] of rows) {
      const seq = timeline?.get(n)?.start?.seq
      const turn = turnId(sourceSession(session,seq,links),n)
      const entries = index.get(turn)
      if (!entries) continue
      roots.reverse()
      for (const entry of entries) {
        for (const root of roots) {
          const range = rangeIn(root,entry.anchor)
          if (!range) continue
          resize.observe(root)
          spots.push({entry,root,range,seq,left:0,top:0,bottom:0,y:0,badgeY:0,right:0,visible:false})
          break
        }
      }
    }
    const plain = spots.filter(s=>s.entry.mark && s.entry.mark.underline!==false)
    const asked = spots.filter(s=>s.entry.continuation || s.entry.forks.length || s.entry.waiting.length || s.entry.extracts.length)
    const cleanup = [paint(plain.map(s=>s.range),'adhdcanvas'),paint(asked.map(s=>s.range),'adhdcanvas-asked')]
    clear = ()=>cleanup.forEach(fn=>fn?.())
  }

  const measure = () => {
    frame = 0
    if (dirty) bind()
    const box = content.getBoundingClientRect()
    const height = Math.min(box.bottom,composer?.getBoundingClientRect().top ?? box.bottom) - box.top
    const width = scroller.clientWidth
    const reserve = parseFloat(getComputedStyle(content).getPropertyValue('--dsh-chat-end-reserve-max'))
    const panel = content.querySelector<HTMLElement>('[data-session-panel]')
    const edge = panel?.getBoundingClientRect().left
    hits = []
    const measured:ChatSpot[] = []
    for (const spot of spots) {
      const {root,range,entry} = spot
      const parts = [...range.getClientRects()].filter(r=>r.width && r.height)
      const seen = parts.filter(r=>r.bottom>box.top && r.top<box.top+height)
      for (const rect of seen) hits.push({key:entry.id,root,rect})
      const rect = seen[0] ?? parts[0]
      if (!rect) continue
      const top=rect.top-box.top, bottom=rect.bottom-box.top
      const right = root.getBoundingClientRect().right-box.left
      measured.push({...spot, left:rect.left-box.left, top, bottom, right, y:(top+bottom)/2, visible:!!seen.length})
    }
    measured.sort((a,b)=>a.y-b.y)
    let prev = -Infinity
    for (const spot of measured) {
      if (!spot.visible) continue
      spot.badgeY=prev=Math.max(prev+24,spot.y)
    }
    const available = edge && edge>box.left ? edge-box.left : width
    update({spots:measured,width:available,height,dockWidth:!panel && reserve>=264 ? Math.min(326,reserve-44) : 0})
  }
  function schedule() { if (!frame) frame=requestAnimationFrame(measure) }
  const observer = new MutationObserver(records=>{
    if (!records.some(r=>{
      const el = r.target instanceof Element ? r.target : r.target.parentElement
      if (!el || el.closest('[data-composer-seat],[data-text-interaction-surface]')) return false
      if (el.closest('[data-chat-aside]')) return true
      if (r.type==='attributes' || el.closest('[data-text-interaction-source]')) return true
      return [...r.addedNodes,...r.removedNodes].some(node=>node instanceof Element &&
        (node.matches('[data-chat-flow],[data-text-interaction-source]') || node.querySelector('[data-chat-flow],[data-text-interaction-source]')))
    })) return
    dirty=true
    schedule()
  })
  observer.observe(scroller,{subtree:true,childList:true,attributes:true,attributeFilter:['data-text-interaction-source','data-chat-turn','hidden']})

  function hit(e:MouseEvent) {
    if (e.buttons || !window.getSelection()?.isCollapsed || !(e.target instanceof Element) ||
      e.target.closest('a,button,input,textarea,[contenteditable=true]')) return
    const target=e.target
    return hits.filter(({rect:r,root})=>root.contains(target) && e.clientX>=r.left &&
      e.clientX<r.right && e.clientY>=r.top && e.clientY<r.bottom).sort((a,b)=>a.rect.width-b.rect.width)[0]
  }
  function reset() {
    if (over) over.style.cursor=''
    over=undefined
    last=undefined
  }
  function move(e:PointerEvent) {
    const item=hit(e)
    if (last===item?.key) return
    reset()
    if (item) {
      over=item.root
      over.style.cursor='pointer'
      last=item.key
    }
    actions.current.peek(last)
  }
  function leave() { reset(); actions.current.peek() }
  function down() { actions.current.hidePreview() }
  function click(e:MouseEvent) {
    const item=hit(e)
    if (!item || e.defaultPrevented) return
    e.preventDefault()
    actions.current.open(item.key)
  }
  scroller.addEventListener('pointermove',move)
  scroller.addEventListener('pointerleave',leave)
  scroller.addEventListener('pointerdown',down)
  scroller.addEventListener('click',click,true)
  scroller.addEventListener('scroll',schedule,true)
  measure()
  return ()=>{
    reset()
    clear()
    observer.disconnect()
    resize.disconnect()
    cancelAnimationFrame(frame)
    scroller.removeEventListener('pointermove',move)
    scroller.removeEventListener('pointerleave',leave)
    scroller.removeEventListener('pointerdown',down)
    scroller.removeEventListener('click',click,true)
    scroller.removeEventListener('scroll',schedule,true)
  }
}
