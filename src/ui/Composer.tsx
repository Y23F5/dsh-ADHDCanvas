import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Button, IconBranchOutlineRegular, IconCloseOutlineRegular, IconSendOutlineRegular, IconStopFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Interaction } from './ActivityLog.tsx'
import { Materials } from './Merge.tsx'
import { references, type Material } from '../core/materials.ts'
import { ModelMenu } from './ModelMenu.tsx'
import { NoteMenu } from './NoteMenu.tsx'
import type { BranchDraft, Canvas, Draft, Note } from '../dsh/board.ts'
import { selectedPassage, type AskBranch } from './Answer.tsx'
import type { SessionId } from '../dsh/contract.ts'
import { correctionQuote, withNotes, separateQuestion } from '../core/quote.ts'
import { evaluate } from '../core/review.ts'
import type { Resolved } from '../dsh/paper.ts'
import { adapterFor } from '../dsh/library.ts'
import { cancel, submit } from '../dsh/send.ts'
import type { Turn } from '../core/turn.ts'

export type ComposerProps = {
  canvas: Canvas
  session: SessionId
  turn?: Turn
  leaf: boolean
  running: boolean
  sent: (id: SessionId) => void
  branch?: BranchDraft
  onAsk?: AskBranch
  basket?: Material[]
  setBasket?: (items:Material[]) => void
  note?: Note
  consumed?: () => void
}

export function Composer({ canvas, session, turn, leaf, running, sent, branch, onAsk, basket, setBasket, note, consumed }: ComposerProps) {
  const source = turn?.id ?? session
  const key = branch?.id ?? source
  const [content, setContent] = useState<Draft>(() => {
    const saved = canvas.drafts.get(key)
    if (saved) return saved
    const failed = !branch && turn?.state === 'error' && !turn.question && canvas.submitted.get(session)
    const { text, notes, correction } = separateQuestion(failed ? failed.text : '')
    return { text: [correction, text].filter(Boolean).join('\n\n'), notes: notes ?? [] }
  })
  const { text: draft, notes } = content
  const [omit, setOmit] = useState(!!branch?.omitCorrection)
  function omitCorrection(value: boolean) {
    setOmit(value)
    if (branch) canvas.updateBranch(key, { omitCorrection: value })
  }
  const review = useSyncExternalStore(canvas.reviews.state.subscribe, canvas.reviews.state.getSnapshot)[source]
  const correction = useMemo(() => {
    if (omit || !turn || !review?.revised || !review.report) return ''
    const audit = evaluate(turn.answer, review.report, review.check)
    return audit.status === 'revised' ? correctionQuote(audit.edits) : ''
  }, [omit, turn, review])
  const [error, setError] = useState('')
  const [busy, setPending] = useState(false)
  const pending = busy || !!branch?.sending || !!branch?.target
  const lock = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const attachments = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const area = attachments.current
    if (area && notes.length) area.scrollTop = area.scrollHeight
  }, [notes.length])
  const materials = branch?.materials ?? basket ?? []
  const quote = branch?.quote
  const branching = !!turn && !leaf
  const stopping = running && !branching && !branch

  function change(value: string, nextNotes = notes) {
    const next = { text: value, notes: nextNotes }
    if (branch?.parked) {
      const store = canvas.storage.board(branch.root)
      const p = store.getSnapshot()
      const notes = p.notes?.map(n => n.id === branch.parked ? { ...n, text:value } : n)
      if (notes) store.set({ ...p, notes })
    }
    setContent(next)
    if (value || nextNotes.length) canvas.drafts.set(key, next)
    else canvas.drafts.delete(key)
  }

  const lastNote = useRef<Note>(undefined)
  useEffect(() => {
    if (note && note !== lastNote.current) {
      lastNote.current = note
      change([draft, note.text].filter(Boolean).join('\n\n'))
      input.current?.focus()
      consumed?.()
    }
  }, [note, consumed])

  async function send() {
    if (lock.current || pending || (!stopping && !draft.trim())) return
    lock.current = true
    setPending(true)
    if (branch) canvas.updateBranch(key, { sending: true, error: undefined })
    setError('')
    try {
      if (stopping) {
        await cancel(canvas.host, session)
        return
      }
      const images: {name:string;url:string}[] = []
      const resolved: Material[] = []
      // Share a document load across the regions of one paper, keeping the chosen order.
      const parts = new Map<string, Resolved>()
      const batches = new Map<string, Material[]>()
      for (const m of materials) if (m.paper) {
        const key = m.paper.provider + '/' + m.paper.version
        const batch = batches.get(key) ?? []
        batch.push(m)
        batches.set(key, batch)
      }
      for (const batch of batches.values()) {
        await Promise.all(batch.map(async m => {
          const ref = m.paper!
          parts.set(m.id, await adapterFor(canvas, ref).resolve(ref, 'original'))
        }))
      }
      for (const m of materials) {
        const ref = m.paper
        if (!ref) { resolved.push(m); continue }
        const part = parts.get(m.id)!
        if (ref.image && !part.url) throw Error('图片加载失败，请检查论文来源')
        if (part.url) images.push({name:'figure-' + (images.length+1) + '.png', url:part.url})
        const body = [part.url ? '附图 ' + images.length + ' · ' + part.text : part.text,
          ref.note && '我的备注 · ' + ref.note].filter(Boolean).join('\n')
        resolved.push({...m, text:body})
      }
      const text = withNotes([correction, draft.trim()].filter(Boolean).join('\n\n'), [...references(resolved), ...notes])
      const target = await submit(canvas, branching && turn
        ? { kind: 'branch', turn, quote, text }
        : { kind: 'continue', id: session, turn, quote, text }, images)
      if (!branch) {
        change('', [])
        if (!turn && materials.length) {
          const board = canvas.storage.board(canvas.rootOf(target))
          const prefs = board.getSnapshot()
          board.set({...prefs, inputs:{ ...prefs.inputs, [target + ':1']:materials.map(m => m.id) }})
          setBasket?.([])
        }
      }
      sent(target)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      if (branch) canvas.updateBranch(key, { sending: false, error: message })
      else setError(message)
    } finally {
      lock.current = false
      setPending(false)
    }
  }
  useEffect(() => {
    if (basket?.length) input.current?.focus({preventScroll:true})
  }, [basket])
  const label = stopping ? '停止回答' : branching ? '发送到新分支' : turn ? '发送追问' : '发送问题'
  return <div className="ac-composer-box">
    {!branch && <Interaction host={canvas.host} id={session} />}
    {(error || branch?.error) && <div role="alert">{error || branch?.error}</div>}
    <div className="ac-composer">
      {!!materials.length && <Materials canvas={canvas} items={materials} locked={pending}
        change={items => branch ? canvas.updateBranch(key, { materials:items }) : setBasket?.(items)} />}
      <div className="ac-attachments" ref={attachments}>
        {quote && <div className="ac-quotation"><span title={quote.text}>{quote.text}</span>
          <Button size="sm" aria-label="移除引用" disabled={pending} onClick={() => canvas.updateBranch(key, { quote: undefined })}><IconCloseOutlineRegular /></Button>
        </div>}
        {notes.map(text => <div className="ac-attached-note" key={text}>
          <span>备注</span><span title={text}>{text}</span>
          <Button size="sm" disabled={pending} aria-label="移除备注" title="从本次提问移除"
            onClick={() => change(draft, notes.filter(n => n !== text))}><IconCloseOutlineRegular /></Button>
        </div>)}
        {correction && <div className="ac-correction">
          <span>{correction.replace(/^> /gm, '').replaceAll('**', '')}</span>
          <Button size="sm" disabled={pending} title="本次提问移除修订" aria-label="移除修订" onClick={() => omitCorrection(true)}>
            <IconCloseOutlineRegular />
          </Button>
        </div>}
        {omit && review?.revised && <Button size="sm" disabled={pending} onClick={() => omitCorrection(false)}>附上已核实的修订</Button>}
      </div>
      <textarea ref={input} autoFocus={!turn && !!notes.length} rows={2} disabled={pending} value={draft} onChange={e => change(e.target.value)}
        aria-label={branch ? (branching ? '输入分支问题' : '输入追问') : '输入问题'}
        placeholder={branching ? '从这里分支提问…' : turn ? '在当前会话追问…' : '想探索什么？'}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault()
            if (!stopping) void send()
          }
        }} />
      <div className="ac-composer-bar">
        {turn && onAsk && !running && <Button size="sm" disabled={pending}
          title="在画布上新建分支"
          onMouseDown={e => e.preventDefault()}
          onClick={e => { onAsk(turn.id, selectedPassage(e.currentTarget.closest('.ac-reader'), canvas, turn.id), content); change('', []) }}>
          <IconBranchOutlineRegular />分支提问
        </Button>}
        <NoteMenu canvas={canvas} session={session} quote={quote?.text} disabled={pending} attached={notes} onAdd={text => {
          if (!notes.includes(text)) change(draft, [...notes, text])
          input.current?.focus({ preventScroll: true })
          return true
        }} />
        {branch && pending && !branch.error && <span className="ac-subtle" role="status">{branch.target ? '等待回答…' : '发送中…'}</span>}
        <ModelMenu host={canvas.host} session={session} report={setError} locked={pending || running} />
        <Button className="ac-send" size="sm" variant="primary" aria-label={label} title={label}
          disabled={pending || (!stopping && !draft.trim())} onClick={() => void send()}>
          {stopping ? <IconStopFillRegular /> : <IconSendOutlineRegular />}
        </Button>
      </div>
    </div>
  </div>
}
