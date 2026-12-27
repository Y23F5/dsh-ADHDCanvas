import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { chatAnchors, type ChatAnchor } from '../core/chatMargin.ts'
import { draftReply, ownerOf, type Link } from '../core/graph.ts'
import { separateQuestion, withQuote } from '../core/quote.ts'
import type { Turn } from '../core/turn.ts'
import type { Canvas, Note } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'
import { ActivityLog } from './ActivityLog.tsx'
import { MarkActions, NewChat } from './Annotations.tsx'
import { Excerpt, labels } from './Excerpt.tsx'
import { ReadingRow } from './ReadingRow.tsx'
import { MarginBadge, Sidenote, useMargin } from './Sidenote.tsx'
import { observeChat, type ChatSpot, type Frame } from './chatRanges.ts'
import { paint } from './ranges.ts'
import { useThreads } from './useThreads.ts'

type Props = { canvas:Canvas; session:SessionId }
type Controls = ReturnType<typeof useMargin>
const idle:string[] = []
const count = (entry:ChatAnchor)=>Number(!!entry.continuation)+entry.forks.length
const empty:Frame={spots:[],width:0,height:0,dockWidth:0}

export function ChatMargin({canvas, session}:Props) {
  const marker=useRef<HTMLSpanElement>(null)
  const [content,mount]=useState<HTMLElement>()
  const {status}=canvas.storage
  const ready=useSyncExternalStore(status.subscribe,status.getSnapshot).ready
  const links=useSyncExternalStore(canvas.links.subscribe,canvas.links.getSnapshot)
  useLayoutEffect(()=>{ mount(marker.current?.closest<HTMLElement>('[data-conversation-content]') ?? undefined) },[])
  return <>
    <span hidden ref={marker}/>
    {ready && content && createPortal(<ChatLayer canvas={canvas} session={session} links={links}
      content={content} root={canvas.rootOf(session)}/>,content)}
  </>
}

function ChatLayer({canvas,session,root,links,content}:Props & {root:SessionId;links:Link[];content:HTMLElement}) {
  const board=canvas.storage.board(root)
  const prefs=useSyncExternalStore(board.subscribe,board.getSnapshot)
  const marks=useSyncExternalStore(canvas.marks.subscribe,canvas.marks.getSnapshot)
  const index=useMemo(()=>chatAnchors(root,links.filter(l=>l.root===root),prefs,marks),[root,links,prefs,marks])
  const [frame,update]=useState(empty)
  const controls=useMargin()
  const {current,pinned,fix,close}=controls
  const active=frame.spots.find(s=>s.entry.id===current)
  const jump=useRef<(()=>void)|undefined>(undefined)
  function open(id:string) {
    if (id===pinned && jump.current) jump.current()
    else fix(id)
  }
  const actions=useRef({ ...controls,open })
  useLayoutEffect(()=>{ actions.current={ ...controls,open } })
  useEffect(()=>{
    if (!index.size) { update(empty); return }
    return observeChat(content,canvas,session,index,actions,update)
  },[index,content,canvas,session])
  useLayoutEffect(()=>{
    if (!current) return
    if (!active || (!pinned && !active.visible)) { close(); return }
    return paint([active.range],'adhdcanvas-active')
  },[active?.range,active?.visible,current,pinned])
  useEffect(()=>{
    if (!current) return
    function escape(e:KeyboardEvent) {
      if (e.key==='Escape' && !e.defaultPrevented && content.getClientRects().length &&
        !document.querySelector('[role=dialog]')) actions.current.close()
    }
    document.addEventListener('keydown',escape)
    return ()=>document.removeEventListener('keydown',escape)
  },[current,content])

  if (!frame.spots.length || frame.height<=0) return null
  const side=!!pinned && frame.dockWidth>0
  return <div className="ac-chat-layer" style={{height:frame.height}} data-docked={side || undefined}
    onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
    {frame.spots.map(s=>{
      if (!s.visible || s.badgeY>frame.height-10 || s.badgeY<10 || frame.width-s.right<34) return null
      const entry=s.entry, n=count(entry)
      const kind=n ? n+' 条追问' : entry.waiting.length ? '待问' : entry.extracts.length ? '带回的解释' : '划线和备注'
      return <MarginBadge key={entry.id} id={entry.id} controls={controls} open={open}
        label={entry.anchor.text.slice(0,48)+' · '+kind} count={n} waiting={!!entry.waiting.length}
        style={{top:s.badgeY,left:s.right+3}}/>
    })}
    {active && <ChatNote key={active.entry.id} canvas={canvas} spot={active} controls={controls}
      frame={frame} jump={jump} side={side}/>}
  </div>
}

type NoteProps = { canvas:Canvas; spot:ChatSpot; controls:Controls; frame:Frame; side:boolean
  jump:{current:(()=>void)|undefined} }
function ChatNote(props:NoteProps) {
  const {entry}=props.spot
  if (!count(entry)) return <NoteCard {...props} replies={[]}/>
  return <Replies {...props}/>
}

function Replies(props:NoteProps) {
  const {canvas,spot,controls}=props
  const {entry,seq}=spot
  // The preview reads just the first reply. Opening the note adds its sibling forks.
  const owner=ownerOf(entry.turn) as SessionId
  const lanes=useMemo(()=>controls.pinned ? entry.forks : entry.forks.slice(0,entry.continuation ? 0 : 1),
    [entry,controls.pinned])
  const through=useMemo(()=>({session:owner,seq}),[owner,seq])
  const {histories}=useThreads(canvas.host,owner,lanes,owner,idle,undefined,through)
  const sessions=entry.continuation ? [owner] : []
  for (const link of lanes) sessions.push(link.session as SessionId)
  const replies:Turn[]=[]
  let status=''
  for (const id of sessions) {
    const history=histories.get(id)
    const turn=history && draftReply(history.turns,entry.turn,id)
    if (turn?.question.startsWith(withQuote('',entry.anchor))) replies.push(turn)
    else status=history?.error ?? (!history || history.loading ? '正在读取追问…' : '这条追问暂时无法读取')
  }
  return <NoteCard {...props} replies={replies} status={status}/>
}

function NoteCard({canvas,spot,frame,controls,side,jump,replies,status}:NoteProps & {replies:Turn[];status?:string}) {
  const {entry,seq}=spot
  const {turn,anchor,mark,extracts,waiting}=entry
  const session=ownerOf(turn) as SessionId
  const {state}=canvas.reviews
  const reviews=useSyncExternalStore(state.subscribe,state.getSnapshot)
  const source=canvas.sources.provider.getSnapshot()
  useEffect(()=>{ for (const t of replies) canvas.reviews.load(t) },[canvas,replies])
  const first=replies[0]
  const [choice,choose]=useState<string | null>()
  const selected=choice===undefined ? first : replies.find(t=>t.id===choice)
  const title=(t:Turn)=>{
    const raw=separateQuestion(t.question,anchor).text
    return source?.splitQuestion?.(raw)?.text || raw || '继续对话'
  }
  const answer=(t:Turn)=>reviews[t.id]?.revised ?? t.answer
  const question=first ? title(first) : extracts[0]?.question || waiting[0]?.text
  const summary=first ? answer(first) || first.error || '回答中…'
    : status || extracts[0]?.source.anchor.text || mark?.note || (waiting.length ? '待问' : '查看划线')
  function locate(id:string,start?:number) {
    controls.close()
    canvas.open({session:ownerOf(id) as SessionId,turn:id,seq:start,locateFrom:turn})
  }
  useLayoutEffect(()=>{
    const target=selected ?? first
    const id=target?.id ?? extracts[0]?.source.turn
    jump.current=id ? ()=>locate(id,target?.startSeq) : undefined
    return ()=>{ jump.current=undefined }
  },[jump,selected,first,extracts])
  function resume(note:Note) {
    const cached=canvas.branches.getSnapshot().find(d=>d.parked===note.id)
    const draft=cached?.id ?? canvas.branch(canvas.rootOf(session),turn,note.quote,{text:note.text,notes:[]})
    if (!cached) canvas.updateBranch(draft,{parked:note.id})
    canvas.open({session,turn,draft,seq})
  }
  return <Sidenote controls={controls} quote={anchor.text} question={question} summary={summary}
    side={side} style={position(frame,spot,side,!!controls.pinned)}
    reveal={()=>{ const el=spot.root.closest('[data-conversation-scroll]')
      el?.scrollBy({top:spot.y-frame.height*.38,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}) }}
    footer={<MarkActions canvas={canvas} turn={turn} anchor={anchor} mark={mark}
      noteLabel={document.querySelector('[data-annotation-for-dsh]') ? '画布备注' : '备注'}
      consume={()=>true} ask={m=>canvas.open({session,turn,seq,draft:canvas.branch(canvas.rootOf(session),turn,m)})} />}>
    {mark?.note && <div className="ac-note-copy">{mark.note}<NewChat canvas={canvas} turn={turn} note={mark.note}/></div>}
    {replies.map(t=><ReadingRow key={t.id} expanded={selected===t} title={title(t)}
      onToggle={()=>choose(selected===t ? null : t.id)} locate={()=>locate(t.id,t.startSeq)}>
      <ActivityLog steps={t.activity}/>
      {reviews[t.id]?.revised && <small className="ac-subtle">核实修订版</small>}
      <div data-ac-answer={t.id}><MarkdownText text={answer(t)} labels={labels} streaming={t.state==='running'}/></div>
      {t.error && <p role="alert">{t.error}</p>}
    </ReadingRow>)}
    {status && <small className="ac-subtle">{status}</small>}
    {extracts.map((item,i)=><ReadingRow key={item.id} badge="带回" expanded={!first && !i}
      title={item.question || item.source.anchor.text} locate={()=>locate(item.source.turn)}>
      <Excerpt markdown={item.markdown} text={item.source.anchor.text}/>
    </ReadingRow>)}
    {waiting.map(n=><button key={n.id} className="ac-thread-q" onClick={()=>resume(n)}>
      <small>待问</small><b>{n.text || '从这句继续提问'}</b>
    </button>)}
  </Sidenote>
}

function position({width:w,height:h,dockWidth}:Frame,s:ChatSpot,side:boolean,pinned:boolean) {
  if (side) {
    const top=Math.max(8,Math.min(s.y-22,h-456))
    return {right:12,width:dockWidth,top,maxHeight:h-top-8}
  }
  const width=Math.min(w-16,pinned ? 344 : 292)
  const left=Math.max(8,Math.min(s.left-14,w-width-8))
  if (pinned && !s.visible) return {left,width,top:8,maxHeight:h-16}
  if (s.y>h/2) {
    const bottom=Math.max(8,h-s.top+7)
    return {left,width,bottom,maxHeight:h-bottom-8}
  }
  const top=Math.max(8,s.bottom+7)
  return {left,width,top,maxHeight:h-top-8}
}
