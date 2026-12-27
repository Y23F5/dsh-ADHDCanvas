import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { IconCloseOutlineRegular, IconPinOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { preview } from '../core/turn.ts'

export function useMargin() {
  const [pinned,pin] = useState<string>()
  const [hovered,hover] = useState<string>()
  const timer = useRef<number>(undefined)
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
  function hidePreview() { cancel(); hover(undefined) }
  useEffect(()=>cancel,[])
  return { pinned, current:pinned ?? hovered, cancel, peek, close, fix, hidePreview }
}

type Controls = ReturnType<typeof useMargin>

export function MarginBadge({controls, id, open, label, count:n, waiting, style}:{
  controls:Controls; id:string; open:(key:string)=>void; label:string; count:number; waiting?:boolean; style:CSSProperties
}) {
  return <button type="button" className="ac-margin-anchor" style={style}
    aria-label={label} aria-expanded={controls.pinned===id} data-current={controls.current===id || undefined}
    onPointerEnter={()=>controls.peek(id)} onPointerLeave={()=>controls.peek()} onClick={()=>open(id)}>
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M4 3.5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4.5 3v-3H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z" strokeLinejoin="round"/>
    </svg>{n || (waiting ? '·' : '')}
  </button>
}

export function Sidenote({controls, quote, question, summary, side, style, reveal, hidden, children, footer}:{
  controls:Controls; quote:string; question?:string; summary:string; side:boolean; style:CSSProperties
  reveal:()=>void; hidden?:boolean; children:ReactNode; footer:ReactNode
}) {
  const {current,pinned,cancel,peek,close,fix}=controls
  const pin=()=>current && fix(current)
  return <aside className="ac-sidenote" aria-label={pinned ? '右侧批注' : '悬浮预览'}
    data-pinned={!!pinned} data-side={!!pinned && side} hidden={hidden}
    style={style} onPointerEnter={cancel} onPointerLeave={()=>peek()}>
    <header>
      <button className="ac-note-quote" title={quote} onClick={pinned ? reveal : pin}>{quote}</button>
      {!pinned && <button className="ac-note-icon" title="固定批注" aria-label="固定批注" onClick={pin}><IconPinOutlineRegular size={15}/></button>}
      <button className="ac-note-icon" aria-label="关闭批注" onClick={close}><IconCloseOutlineRegular size={15}/></button>
    </header>
    {!pinned ? <button className="ac-preview-copy" onClick={pin}>
      {question && <strong>{question}</strong>}
      <span>{preview(summary)}</span>
    </button> : <>
      <div className="ac-document ac-note-body">{children}</div>
      <footer>{footer}</footer>
    </>}
  </aside>
}
