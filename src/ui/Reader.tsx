import { Button, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconCloseOutlineRegular, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ActivityLog } from './ActivityLog.tsx'
import type { ReactNode } from 'react'
import type { Turn } from '../core/turn.ts'

export const labels = { code: { copyLabel: '复制', copiedLabel: '已复制' }, footnotes: '脚注' }

export function Reader({ turn, attempted, previous, next, select, close, children }: {
  turn: Turn
  attempted?: string
  children: ReactNode
  previous?: Turn
  next?: Turn
  select: (id: string) => void
  close: () => void
}) {
  return <aside className="ac-reader" aria-label="阅读">
    <div className="ac-reader-head">
      <Button size="sm" aria-label="上一轮" disabled={!previous} onClick={() => previous && select(previous.id)}><IconChevronLeftOutlineRegular /></Button>
      <span>第 {turn.number} 轮</span>
      <Button size="sm" aria-label="下一轮" disabled={!next} onClick={() => next && select(next.id)}><IconChevronRightOutlineRegular /></Button>
      <span className="ac-model-name">{turn.model}</span>
      <Button size="sm" aria-label="收起阅读区" onClick={close}><IconCloseOutlineRegular /></Button>
    </div>
    <div className="ac-document" key={turn.id}>
      {(turn.question || attempted) && <p className="ac-ask">{turn.question || attempted}</p>}
      <ActivityLog steps={turn.activity} />
      {turn.answer && <MarkdownText text={turn.answer} labels={labels} streaming={turn.state === 'running'} />}
      {turn.state === 'running' && <span className="ac-subtle" role="status">正在回答…</span>}
      {turn.state === 'stopped' && <span className="ac-subtle">已停止</span>}
      {turn.error && <div role="alert">{turn.error}</div>}
    </div>
    {children}
  </aside>
}
