import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Canvas, Draft } from '../dsh/board.ts'
import type { Turn } from '../core/turn.ts'
import { matchingMark, type Anchor, type Mark } from '../core/quote.ts'
import { bindMarks, markText, readSelection, reveal } from './ranges.ts'
import { MarkActions, NewChat } from './Annotations.tsx'

import { excerptMarkdown, labels } from './Excerpt.tsx'

const empty: Mark[] = []

export type AskBranch = (id: string, quote?: Mark, draft?: Draft) => void

export function selectedPassage(container: Element | null, canvas: Canvas, id: string) {
  const root = container?.querySelector<HTMLElement>('[data-ac-answer]')
  const selected = root && readSelection(root)
  if (!selected) return
  window.getSelection()?.removeAllRanges()
  return matchingMark(canvas.marks.getSnapshot()[id] ?? empty, selected.anchor, root.textContent) ?? selected.anchor
}

export function Answer({ turn, canvas, jump, onAsk }: { turn: Turn; canvas: Canvas; jump?: Anchor; onAsk: AskBranch }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pick, setPick] = useState<{ anchor: Anchor; below: boolean; top: number }>()
  const [focus, point] = useState<Anchor | undefined>(jump)
  const [missing, warn] = useState(false)
  const marks = useSyncExternalStore(canvas.marks.subscribe, canvas.marks.getSnapshot)[turn.id] ?? empty
  const streaming = turn.state === 'running'
  useLayoutEffect(() => {
    const root = ref.current
    if (!root || streaming) return
    return bindMarks(root, marks, (anchor, e) => {
      point(undefined)
      canvas.markAction.set({ turn: turn.id, anchor, ask: mark => onAsk(turn.id, mark), at: { x: e.clientX, y: e.clientY } })
    })
  }, [marks, turn.id, turn.answer, streaming, canvas, onAsk])
  useEffect(() => { point(jump) }, [jump])
  useLayoutEffect(() => {
    const root = ref.current
    if (!root || !focus) { warn(false); return }
    warn(!reveal(root, focus))
    return markText(root, [focus], 'adhdcanvas-focus')
  }, [focus, turn.answer])
  useEffect(() => {
    const root = ref.current
    if (!root || streaming) return
    function update() {
      const selected = readSelection(root!)
      if (!selected) return setPick(undefined)
      const box = root!.getBoundingClientRect()
      const { anchor, rect } = selected
      const scale = box.width / root!.offsetWidth || 1
      const below = rect.top - 76 * scale < (root!.closest('.ac-document')?.getBoundingClientRect().top ?? 0)
      const top = ((below ? rect.bottom : rect.top) - box.top) / scale + (below ? 5 : -5)
      setPick({ anchor, top, below })
    }
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [streaming])
  const marked = pick && matchingMark(marks, pick.anchor, ref.current?.textContent ?? '')
  const count = marks.filter(m => m.underline !== false).length
  const notes = marks.filter(m => m.note).length
  function consume() {
    window.getSelection()?.removeAllRanges()
    setPick(undefined)
    point(undefined)
    return true
  }
  const version = canvas.reviews.state.getSnapshot()[turn.id]?.revised === turn.answer ? 'revised' as const : 'original' as const
  const actions = { canvas, version, format: (anchor:Anchor) => excerptMarkdown(ref.current,anchor), turn: turn.id, ask: (mark: Mark) => onAsk(turn.id, mark), consume }
  return <>
    {missing && <p className="ac-subtle">原句已变化，可查看原回答。</p>}
    <div className="ac-answer">
      <div ref={ref} data-ac-answer={turn.id}><MarkdownText text={turn.answer} labels={labels} streaming={streaming} /></div>
      {pick && <div className="ac-popup" style={{ top: pick.top }} data-below={pick.below} onPointerDown={e => e.preventDefault()}>
        <MarkActions {...actions} anchor={pick.anchor} mark={marked} />
      </div>}
    </div>
    {!!marks.length && <details className="ac-log ac-marks">
      <summary>{[count && count + ' 处划线', notes && notes + ' 条备注'].filter(Boolean).join(' · ')}</summary>
      {marks.map(m => <div key={m.offset + ':' + m.text} className="ac-mark-entry">
        <div className="ac-quotation"><button title="定位原文" onClick={() => point({ ...m })}>{m.text}</button></div>
        {m.note && <div className="ac-mark-preview">
          <div className="ac-mark-body">{m.note}</div>
          <NewChat canvas={canvas} turn={turn.id} note={m.note} />
        </div>}
        <MarkActions {...actions} anchor={m} mark={m} />
      </div>)}
    </details>}
  </>
}
