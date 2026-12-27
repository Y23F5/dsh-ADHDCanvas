import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { SelectionActionOwnerProps } from '@deepseek-ai/dsh-message-quotes/client'
import { Button, IconHubOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Canvas } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'
import { sourceSession } from '../core/chatMargin.ts'
import { ChatMargin } from './ChatMargin.tsx'
import { turnId } from '../core/turn.ts'
import { currentSelection } from './ranges.ts'
import { matchingMark, noteText, type Mark } from '../core/quote.ts'
import { MarkActions } from './Annotations.tsx'
import { NoteMenu } from './NoteMenu.tsx'

function source(canvas: Canvas, session: SessionId, turn: number) {
  const map = canvas.host.uiConversation.binding(session).target('chat').getSnapshot()?.timeline.turns
  const seq = map?.get(turn)?.start?.seq
  const owner = sourceSession(session, seq, canvas.links.getSnapshot()) as SessionId
  return { session: owner, turn: turnId(owner, turn), seq }
}

function openBranch(canvas: Canvas, target: ReturnType<typeof source>, mark: Mark) {
  const draft = canvas.branch(canvas.rootOf(target.session), target.turn, mark)
  canvas.open({ ...target, draft })
}

function Selection({ canvas, session, readText, clearSelection, dismiss }: SelectionActionOwnerProps & {
  canvas: Canvas; session: SessionId
}) {
  const marks = useSyncExternalStore(canvas.marks.subscribe, canvas.marks.getSnapshot)
  const status = useSyncExternalStore(canvas.storage.status.subscribe, canvas.storage.status.getSnapshot)
  const [, update] = useState(0)
  useEffect(() => {
    const change = () => update(n => n + 1)
    document.addEventListener('selectionchange', change)
    return () => document.removeEventListener('selectionchange', change)
  }, [])
  const selected = currentSelection()
  if (!selected || !status.ready) return null
  const target = source(canvas, session, selected.turn)
  const { anchor } = selected
  const mark = matchingMark(marks[target.turn] ?? [], anchor, selected.root.textContent)
  const consume = () => {
    if (!readText()) { dismiss(); return false }
    clearSelection()
    dismiss()
    return true
  }
  return <MarkActions canvas={canvas} anchor={anchor} turn={target.turn} mark={mark}
    noteLabel={document.querySelector('[data-annotation-for-dsh]') ? '画布备注' : '备注'}
    consume={consume} ask={m => openBranch(canvas, target, m)} />
}

function AnswerAction({ canvas, session }: { canvas: Canvas; session: SessionId }) {
  const seat = useRef<HTMLSpanElement>(null)
  function owner() {
    const row = seat.current?.closest<HTMLElement>('[data-chat-turn]')
    if (!row) return
    const n = Number(row.dataset.chatTurn)
    return source(canvas, session, n)
  }
  return <span ref={seat} className="ac-answer-action">
    <Tooltip label="在画布中定位" side="top" portal>
      <Button size="sm" aria-label="在画布中定位" onClick={() => canvas.open(owner() ?? { session })}>
        <IconHubOutlineRegular size={15} />
      </Button>
    </Tooltip>
  </span>
}

export function registerChatActions(ctx: Context, canvas: Canvas) {
  ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register(
    { name: 'conversation.input.overlay', id: 'adhdcanvas' },
    ({ sessionId }) => <ChatMargin key={sessionId} canvas={canvas} session={sessionId} />,
  ))
  ctx.slots.inject('conversation.input.left', () => ctx.slots.register(
    { name: 'conversation.input.left', id: 'adhdcanvas' },
    ({ inputActions }) => <NoteMenu canvas={canvas} onAdd={note =>
      inputActions.insertQuote(noteText(note), { label: '备注', title: '画布备注', body: note })} />,
  ))
  ctx.slots.inject('conversation.chat.selection-actions', () => ctx.slots.register(
    { name: 'conversation.chat.selection-actions', id: 'adhdcanvas' },
    ({ sessionId, readText, clearSelection, dismiss }) => <Selection canvas={canvas} session={sessionId}
      readText={readText} clearSelection={clearSelection} dismiss={dismiss} />,
  ))
  ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register(
    { name: 'conversation.chat.assistant-actions', id: 'adhdcanvas' },
    ({ sessionId }) => <AnswerAction canvas={canvas} session={sessionId} />,
  ))
}
