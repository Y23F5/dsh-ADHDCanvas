import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { usePapers } from './PaperLinks.tsx'
import { CarryAction, type Picked } from './Carry.tsx'
import { ownerOf } from '../core/graph.ts'
import { sameAnchor, type Mark } from '../core/quote.ts'
import type { Canvas, MarkAction } from '../dsh/board.ts'

type Actions = MarkAction & { canvas: Canvas; mark?: Mark; consume: () => boolean }

export function NewChat({ canvas, turn, note }: Pick<Actions, 'canvas' | 'turn'> & { note: string }) {
  const [pending, setPending] = useState(false)
  const [error, report] = useState('')
  async function start() {
    setPending(true)
    report('')
    try {
      await canvas.startWithNote(turn, note)
      canvas.markAction.set(undefined)
    } catch (e) {
      report(e instanceof Error ? e.message : String(e))
    } finally { setPending(false) }
  }
  return <>
    <button className="ac-selection" disabled={pending} type="button"
      onClick={() => void start()}>{pending ? '创建中…' : '带入新对话'}</button>
    {error && <div role="alert">{error}</div>}
  </>
}

export function MarkActions({ canvas, turn, anchor, mark, ask, consume, version, format, noteLabel = '备注' }: Actions & { version?:Picked['version']; format?:(anchor:Mark)=>string|undefined; noteLabel?: string }) {
  const source = canvas.sources.provider
  const Selection = useSyncExternalStore(source.subscribe, source.getSnapshot)?.Selection
  const underlined = !!mark && mark.underline !== false
  const { choices } = usePapers(canvas, turn)
  const target = mark ?? anchor
  function action(label: string, run: () => void) {
    return <button type="button" className="ac-selection" onPointerDown={e => e.preventDefault()}
      onClick={() => { if (consume()) run() }}>{label}</button>
  }
  return <>
    {action(underlined ? '取消划线' : '划线', () => canvas.changeMark(turn, target, { underline: !underlined }))}
    {action(mark?.note ? '编辑备注' : noteLabel, () => canvas.markAction.set({ turn, anchor: target, ask }))}
    {action('分支提问', () => ask(target))}
    {action('稍后研究', () => canvas.park(turn, target))}
    {!!choices.length && action('摘到论文', () => canvas.excerpt.set({turn, text:target.text, items:choices}))}
    <CarryAction turn={turn} anchor={target} consume={consume} version={version} format={format} />
    {Selection && <Selection session={ownerOf(turn)} turn={Number(turn.slice(turn.lastIndexOf(':') + 1))} text={target.text} consume={consume} />}
  </>
}

function MarkPopover({ at, ...props }: Actions & { at: { x: number; y: number } }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const { width, height } = el.getBoundingClientRect()
    el.style.left = Math.max(8, Math.min(innerWidth - width - 8, at.x - width / 2)) + 'px'
    el.style.top = (at.y > height + 20 ? at.y - height - 14 : at.y + 16) + 'px'
  }, [at, props.mark])
  const { canvas } = props
  useEffect(() => {
    const close = () => canvas.markAction.set(undefined)
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close() }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', outside, true)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', outside, true)
      window.removeEventListener('keydown', escape)
    }
  }, [canvas])
  return createPortal(<div ref={ref} className="ac-mark-popup" role="group" aria-label="划线操作">
    {props.mark?.note && <div className="ac-mark-preview">
      <div className="ac-mark-body">{props.mark.note}</div>
      <NewChat canvas={canvas} turn={props.turn} note={props.mark.note} />
    </div>}
    <MarkActions {...props} />
  </div>, document.body)
}

function NoteEditor({ canvas, turn, anchor, mark, consume }: Actions) {
  const [value, set] = useState(mark?.note ?? '')
  const save = (note: string) => {
    canvas.changeMark(turn, anchor, { note })
    consume()
  }
  return <Modal open title={mark?.note ? '编辑备注' : '添加备注'} closeLabel="关闭" onClose={consume}
    footer={<>
      {mark?.note && <Button onClick={() => save('')}>删除备注</Button>}
      <Button onClick={consume}>取消</Button>
      <Button variant="primary" disabled={!value.trim()} onClick={() => save(value)}>保存备注</Button>
    </>}>
    <div className="ac-mark-source">{anchor.text}</div>
    <textarea className="ac-mark-input" aria-label="备注内容" data-modal-autofocus rows={4}
      placeholder="写下想法…" value={value} onChange={e => set(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing && value.trim()) {
          e.preventDefault()
          save(value)
        }
      }} />
  </Modal>
}

// The DSH selection toolbar unmounts as soon as the user starts typing.
export function Annotations({ canvas }: { canvas: Canvas }) {
  const action = useSyncExternalStore(canvas.markAction.subscribe, canvas.markAction.getSnapshot)
  const marks = useSyncExternalStore(canvas.marks.subscribe, canvas.marks.getSnapshot)
  if (!action) return null
  const mark = marks[action.turn]?.find(m => sameAnchor(m, action.anchor))
  const props = { ...action, canvas, mark, consume: () => { canvas.markAction.set(undefined); return true } }
  return action.at ? <MarkPopover {...props} at={action.at} /> : <NoteEditor {...props} />
}
