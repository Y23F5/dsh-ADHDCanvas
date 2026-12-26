import { withQuote } from '../core/quote.ts'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Button, IconBranchOutlineRegular, IconCloseOutlineRegular, IconSendOutlineRegular, IconStopFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Interaction } from './ActivityLog.tsx'
import { ModelMenu } from './ModelMenu.tsx'
import { selectedModel } from '../dsh/models.ts'
import type { Canvas, Note } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'
import { branch, cancel, prompt } from '../dsh/send.ts'
import type { Turn } from '../core/turn.ts'

export type ComposerProps = {
  canvas: Canvas
  session: SessionId
  turn?: Turn
  leaf: boolean
  running: boolean
  sent: (id: SessionId) => void
  note?: Note
  consumed: () => void
}

export function Composer({ canvas, session, turn, leaf, running, sent, note, consumed }: ComposerProps) {
  const key = turn?.id ?? session
  const [draft, setDraft] = useState(canvas.drafts.get(key) ?? (turn?.state === 'error' && !turn.question ? canvas.submitted.get(session)?.text ?? '' : ''))
  const [fork, setFork] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const quote = useSyncExternalStore(canvas.quotes.subscribe, canvas.quotes.getSnapshot)[key]
  useEffect(() => { if (quote) input.current?.focus() }, [quote])
  const branching = !!turn && (!!quote || fork || !leaf)
  const stopping = running && !branching

  function change(value: string) {
    setDraft(value)
    if (value) canvas.drafts.set(key, value)
    else canvas.drafts.delete(key)
  }

  const lastNote = useRef<Note>(undefined)
  useEffect(() => {
    if (note && note !== lastNote.current) {
      lastNote.current = note
      change([draft, note.text].filter(Boolean).join('\n\n'))
      setFork(true)
      input.current?.focus()
      consumed()
    }
  }, [note, consumed])

  async function send() {
    if (lock.current || (!stopping && !draft.trim())) return
    lock.current = true
    setPending(true)
    setError('')
    try {
      if (stopping) {
        await cancel(canvas.host, session)
        return
      }
      const model = branching ? await selectedModel(canvas.host, session) : null
      const target = branching && turn ? await branch(canvas, turn, quote) : session
      const question = withQuote(draft.trim(), quote)
      await prompt(canvas.host, target, question, model)
      canvas.reviews.watch(target, turn?.number ?? 0, question)
      if (quote) canvas.quote(key)
      canvas.submitted.set(target, { after: turn?.number ?? 0, text: draft.trim() })
      change('')
      sent(target)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      lock.current = false
      setPending(false)
    }
  }
  const label = stopping ? '停止回答' : branching ? '发送到新分支' : '发送问题'
  return <div className="ac-composer-box">
    <Interaction host={canvas.host} id={session} />
    {error && <div role="alert">{error}</div>}
    <div className="ac-composer">
      {quote && <div className="ac-quotation"><span title={quote.text}>{quote.text}</span>
        <Button size="sm" aria-label="移除引用" onClick={() => canvas.quote(key)}><IconCloseOutlineRegular /></Button>
      </div>}
      <textarea ref={input} rows={2} disabled={pending} value={draft} onChange={e => change(e.target.value)}
        aria-label="输入问题" placeholder={branching ? '从这里分支提问…' : turn ? '继续追问…' : '想探索什么？'}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault()
            if (!stopping) void send()
          }
        }} />
      <div className="ac-composer-bar">
        {turn && !running && <Button size="sm" disabled={!leaf || pending || !!quote} aria-pressed={branching}
          title={leaf ? '保留当前路径，另开一条分支' : '此轮后面已有对话，追问将另开分支'}
          onClick={() => { setFork(!fork); input.current?.focus() }}>
          <IconBranchOutlineRegular />{branching ? '新分支' : '分支'}
        </Button>}
        <ModelMenu host={canvas.host} session={session} report={setError} locked={pending || running} />
        <Button className="ac-send" size="sm" variant="primary" aria-label={label} title={label}
          disabled={pending || (!stopping && !draft.trim())} onClick={() => void send()}>
          {stopping ? <IconStopFillRegular /> : <IconSendOutlineRegular />}
        </Button>
      </div>
    </div>
  </div>
}
