import { Button, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Source } from './Source.tsx'
import { ActivityLog } from './ActivityLog.tsx'
import { useSyncExternalStore, type ReactNode } from 'react'
import type { Turn } from '../core/turn.ts'
import { ReviewedAnswer } from './Review.tsx'
import type { AskBranch } from './Answer.tsx'
import { type Anchor, separateQuestion } from '../core/quote.ts'
import { annotationText } from '../core/annotation.ts'
import { NewChat } from './Annotations.tsx'
import type { Canvas } from '../dsh/board.ts'

export function Reader({ version, original, canvas, turn, quote, tools, jump, attempted, previous, next, select, onAsk, close, children }: {
  version?: 'original' | 'revised'
  original: () => void
  canvas: Canvas
  turn: Turn
  tools: ReactNode
  quote?: Anchor
  jump?: Anchor
  attempted?: string
  children: ReactNode
  previous?: Turn
  next?: Turn
  select: (id: string, anchor?: Anchor) => void
  onAsk: AskBranch
  close: () => void
}) {
  const question = separateQuestion(turn.question || attempted || '', quote)
  const provider = canvas.sources.provider
  const parts = useSyncExternalStore(provider.subscribe, provider.getSnapshot)?.splitQuestion?.(question.text)
  return <aside className="ac-reader" aria-label="阅读">
    <div className="ac-reader-head">
      <Button size="sm" aria-label="上一轮" disabled={!previous} onClick={() => previous && select(previous.id)}><IconChevronLeftOutlineRegular /></Button>
      <span>第 {turn.number} 轮</span>
      <Button size="sm" aria-label="下一轮" disabled={!next} onClick={() => next && select(next.id)}><IconChevronRightOutlineRegular /></Button>
      <Button size="sm" onClick={original}>按原文阅读</Button>
      <span className="ac-model-name">{turn.model}</span>
      <Button size="sm" aria-label="收起阅读区" onClick={close}><IconCloseOutlineRegular /></Button>
    </div>
    <div className="ac-document" key={turn.id}>
      <Source canvas={canvas} turn={turn} />
      {quote && <button className="ac-source" title="返回原句" disabled={!previous}
        onClick={() => previous && select(previous.id, quote)}>↖ {quote.text}</button>}
      {question.notes?.map((text, i) => /^材料 \d+ · [^\n]+\n/.test(text)
        ? <details className="ac-log" key={i}><summary>{text.slice(0, text.indexOf('\n'))}</summary><pre>{text.slice(text.indexOf('\n') + 1)}</pre></details>
        : <div key={i} className="ac-sent-note"><span>备注</span>{text}</div>)}
      {parts && <details className="ac-log"><summary>随附材料</summary><pre>{parts.attachment}</pre></details>}
      {question.annotations && <details className="ac-log ac-annotations">
        <summary>{question.annotations.length} 条 DSH 批注</summary>
        {question.annotations.map((item, i) => <div className="ac-mark-preview" key={i}>
          <div className="ac-mark-body">#{i + 1} {annotationText(item)}</div>
          <NewChat canvas={canvas} turn={turn.id} note={annotationText(item)} />
        </div>)}
      </details>}
      {question.correction && <div className="ac-correction">{question.correction.replace(/^> /gm, '').replaceAll('**', '')}</div>}
      {question.text && <p className="ac-ask">{parts?.text ?? question.text}</p>}
      <ActivityLog steps={turn.activity} />
      <ReviewedAnswer key={version ?? 'current'} version={version} turn={turn} canvas={canvas} jump={jump} onAsk={onAsk} />
      {turn.state === 'running' && <span className="ac-subtle" role="status">正在回答…</span>}
      {turn.state === 'stopped' && <span className="ac-subtle">已停止</span>}
      {turn.error && <div role="alert">{turn.error}</div>}
      {tools}
    </div>
    {children}
  </aside>
}
