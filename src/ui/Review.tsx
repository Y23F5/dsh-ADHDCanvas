import { useMemo, useState, useSyncExternalStore } from 'react'
import { Button, Switch, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { evaluate } from '../core/review.ts'
import type { Turn } from '../core/turn.ts'
import type { Canvas } from '../dsh/board.ts'
import { ActivityLog, Interaction } from './ActivityLog.tsx'
import { PaperLinks } from './PaperLinks.tsx'
import { Answer, type AskBranch } from './Answer.tsx'
import type { Anchor } from '../core/quote.ts'

export function ReviewSwitch({ canvas }: { canvas: Canvas }) {
  const { enabled, toggle } = canvas.reviews
  const checked = useSyncExternalStore(enabled.subscribe, enabled.getSnapshot)
  return <Tooltip portal side="bottom" label="画布新回答完成后，使用 DSH 只读侧会话核实。有依据的修正再复核一次，会增加模型用量。核实模型可在插件设置中单独选择，可能向其他提供方发送会话内容。">
    <div className="ac-check-switch">
      <span>答案核实</span>
      <Switch checked={checked} onChange={toggle} label="答案核实" />
    </div>
  </Tooltip>
}

const status = {
  preparing: '准备只读核实…', auditing: '正在核对依据…', checking: '正在复核修改…',
  done: '已核实', failed: '核实中断', cancelled: '核实已停止',
}
const verdict = { revised: '已复核修订', confirmed: '依据吻合', uncertain: '待确认 · 保留原文', candidate: '复核待完成' }

export function ReviewedAnswer({ canvas, turn, jump, onAsk, version }: { version?: 'original' | 'revised'; canvas: Canvas; turn: Turn; jump?: Anchor; onAsk: AskBranch }) {
  const { reviews, host } = canvas
  const review = useSyncExternalStore(reviews.state.subscribe, reviews.state.getSnapshot)[turn.id]
  const ref = useSyncExternalStore(reviews.records.subscribe, reviews.records.getSnapshot)[turn.id]
  const [original, showOriginal] = useState(() => version ? version === 'original' : !!jump && turn.answer.includes(jump.text))
  const result = useMemo(() => review?.report && evaluate(turn.answer, review.report, review.check), [turn.answer, review])
  const revised = review?.phase === 'done' && result?.status === 'revised'
  const display = revised && !original ? { ...turn, answer: result.text } : turn
  const canStart = turn.state === 'done' && !!turn.answer && turn.endSeq !== undefined
  return <>
    {review && <div className="ac-review" data-revised={revised || undefined}>
      <div className="ac-review-head">
        <span role="status">{review.phase === 'done' && result ? verdict[result.status] : status[review.phase]}</span>
        {revised && <Button size="sm" onClick={() => showOriginal(!original)}>{original ? '查看修订' : '查看原文'}</Button>}
        {review.live && <Button size="sm" onClick={() => void reviews.stop(turn.id)}>停止核实</Button>}
      </div>
      {review.error && <div role="alert">{review.error}</div>}
      {review.ref && <Interaction id={review.ref.id} host={host} />}
      <details className="ac-log">
        <summary>核实记录{result?.edits.length ? ' · ' + result.edits.length + ' 处修改建议' : ''}</summary>
        {result && <>
          <p>{result.summary}</p>
          {result.message && <p>{result.message}</p>}
          {result.edits.map((edit, index) => <div className="ac-edit" key={index}>
            <del>{edit.before.replaceAll('**', '')}</del> → <ins>{edit.after.replaceAll('**', '')}</ins>
            <p>{edit.reason}</p>
            {result.checks[index] && <p>复核 · {result.checks[index]}</p>}
          </div>)}
          {[...result.evidence, ...result.edits].map((item, i) => <blockquote key={i}>
            {item.excerpt}<cite>{item.source}</cite>
          </blockquote>)}
        </>}
        {review.report && <><strong>独立核实{review.report.model && ' · ' + review.report.model}</strong><ActivityLog steps={review.report.activity} /></>}
        {review.check && <><strong>局部复核</strong><ActivityLog steps={review.check.activity} /></>}
        {ref && <Button size="sm" onClick={() => host.uiWorkspace.openSession(ref.id)}>在 DSH 查看完整记录</Button>}
      </details>
    </div>}
    {turn.answer && <Answer turn={display} canvas={canvas} jump={jump} onAsk={onAsk} />}
    <PaperLinks canvas={canvas} turn={display} />
    {canStart && !review && ref && <span className="ac-subtle">载入核实记录…</span>}
  </>
}

export function ReviewAction({ canvas, turn }: { canvas: Canvas; turn: Turn }) {
  const { reviews } = canvas
  const review = useSyncExternalStore(reviews.state.subscribe, reviews.state.getSnapshot)[turn.id]
  const ref = useSyncExternalStore(reviews.records.subscribe, reviews.records.getSnapshot)[turn.id]
  if (!turn.answer || turn.state !== 'done' || turn.endSeq === undefined || review?.live ||
    review?.phase === 'done' || (!review && ref)) return null
  return <Tooltip portal side="top" label="用 DSH 插件设置中的核实模型在只读侧会话中检查，默认为当前对话模型。选用其他提供方时会向其发送会话内容。">
    <Button size="sm" onClick={() => void reviews.start(turn)}>{review ? '重试核实' : '核实这条回答'}</Button>
  </Tooltip>
}
