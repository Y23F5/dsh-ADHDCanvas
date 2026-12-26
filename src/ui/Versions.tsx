import { useRef, useState } from 'react'
import { Button, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, IconRefreshOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Card } from '../core/graph.ts'
import type { Canvas } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'
import { ReviewAction } from './Review.tsx'
import { regenerate } from '../dsh/send.ts'

export function Versions({ canvas, card, sent, select }: {
  canvas: Canvas
  card: Card
  select: (id: string) => void
  sent: (session: SessionId) => void
}) {
  const { turn, versions } = card
  const index = versions.indexOf(turn.id)
  const lock = useRef(false)
  const [busy, pending] = useState(false)
  const [error, report] = useState('')
  const canRepeat = !!turn.question && turn.replayCut !== undefined && !turn.attachments
  async function repeat() {
    if (lock.current) return
    lock.current = true
    pending(true)
    report('')
    try {
      const id = await regenerate(canvas, card)
      sent(id)
    } catch (e) {
      report(e instanceof Error ? e.message : String(e))
    } finally {
      pending(false)
      lock.current = false
    }
  }
  return <div className="ac-answer-tools">
    {turn.state !== 'running' && <Tooltip label={canRepeat ? '用当前模型重新生成，保留原回答' : '请从原会话重新发送这轮提问'} portal side="top">
      <Button size="sm" disabled={busy || !canRepeat} aria-label="重新生成" onClick={() => void repeat()}>
        <IconRefreshOutlineRegular />{busy ? '准备中…' : '重新生成'}
      </Button>
    </Tooltip>}
    <ReviewAction turn={turn} canvas={canvas} />
    {versions.length > 1 && <div className="ac-versions" aria-label="回答版本">
      <Button size="sm" aria-label="上一版" disabled={!index} onClick={() => select(versions[index - 1]!)}>
        <IconChevronLeftOutlineRegular />
      </Button>
      <span>{index + 1} / {versions.length}</span>
      <Button size="sm" aria-label="下一版" disabled={index + 1 >= versions.length} onClick={() => select(versions[index + 1]!)}>
        <IconChevronRightOutlineRegular />
      </Button>
    </div>}
    {error && <div role="alert">{error}</div>}
  </div>
}
