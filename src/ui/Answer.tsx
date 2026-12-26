import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button, IconCloseOutlineRegular, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Canvas } from '../dsh/board.ts'
import type { Turn } from '../core/turn.ts'
import type { Anchor } from '../core/quote.ts'
import { markText, readSelection, reveal } from './ranges.ts'

export const labels = { code: { copyLabel: '复制', copiedLabel: '已复制' }, footnotes: '脚注' }
const empty: Anchor[] = []

export type AskBranch = (id: string, quote?: Anchor, text?: string) => void

export function Answer({ turn, canvas, jump, onAsk }: { turn: Turn; canvas: Canvas; jump?: Anchor; onAsk: AskBranch }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pick, setPick] = useState<{ anchor: Anchor; left: number; top: number }>()
  const [focus, point] = useState<Anchor | undefined>(jump)
  const [missing, warn] = useState(false)
  const marks = useSyncExternalStore(canvas.marks.subscribe, canvas.marks.getSnapshot)[turn.id] ?? empty
  const streaming = turn.state === 'running'
  useLayoutEffect(() => {
    const root = ref.current
    if (!root || streaming) return
    return markText(root, marks)
  }, [marks, turn.answer, streaming])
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
      const y = (rect.top - box.top) / scale
      const top = rect.top - 45 * scale < (root!.closest('.ac-document')?.getBoundingClientRect().top ?? 0)
        ? (rect.bottom - box.top) / scale + 5 : y - 42
      setPick({ anchor, top, left: Math.max(82, Math.min(box.width / scale - 82, (rect.left - box.left + rect.width / 2) / scale)) })
    }
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [streaming])
  const marked = pick && marks.some(m => m.offset === pick.anchor.offset && m.text === pick.anchor.text)
  function consume(ask: boolean) {
    if (!pick) return
    window.getSelection()?.removeAllRanges()
    point(undefined)
    if (ask) onAsk(turn.id, pick.anchor)
    else canvas.toggleMark(turn.id, pick.anchor)
  }
  return <>
    {missing && <p className="ac-subtle">原句已变化，可查看原回答。</p>}
    <div className="ac-answer">
      <div ref={ref}><MarkdownText text={turn.answer} labels={labels} streaming={streaming} /></div>
      {pick && <div className="ac-popup" style={{ left: pick.left, top: pick.top }} onPointerDown={e => e.preventDefault()}>
        <button className="ac-selection" onClick={() => consume(false)}>{marked ? '取消划线' : '划线'}</button>
        <button className="ac-selection" onClick={() => consume(true)}>分支提问</button>
      </div>}
    </div>
    {!!marks.length && <details className="ac-log ac-marks">
      <summary>{marks.length} 处划线</summary>
      {marks.map(m => <div key={m.offset + ':' + m.text} className="ac-quotation">
        <button title="定位原文" onClick={() => point({ ...m })}>{m.text}</button>
        <Button size="sm" onClick={() => { point(undefined); canvas.toggleMark(turn.id, m) }} aria-label="删除划线"><IconCloseOutlineRegular /></Button>
      </div>)}
    </details>}
  </>
}
