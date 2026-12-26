import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { SelectionActionOwnerProps } from '@deepseek-ai/dsh-message-quotes/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { Button, IconHubOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Canvas } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'
import { ownerOf } from '../core/graph.ts'
import { turnId } from '../core/turn.ts'
import { bindMarks, currentSelection } from './ranges.ts'
import { locate, matchingMark, noteText, type Mark } from '../core/quote.ts'
import { MarkActions } from './Annotations.tsx'
import { NoteMenu } from './NoteMenu.tsx'

function source(canvas: Canvas, session: SessionId, turn: number) {
  const map = canvas.host.uiConversation.binding(session).target('chat').getSnapshot()?.timeline.turns
  const seq = map?.get(turn)?.start?.seq
  // The same prefix can be visible in several DSH forks. Resolve its original lane.
  let owner = session
  const links = canvas.links.getSnapshot()
  for (let i = links.length - 1; i >= 0 && seq !== undefined; i--) {
    const link = links[i]!
    if (link.session === owner && seq <= link.cut) owner = ownerOf(link.from) as SessionId
  }
  return { session: owner, turn: turnId(owner, turn), seq }
}

function openBranch(canvas: Canvas, panel: MainPanelId, target: ReturnType<typeof source>, mark: Mark) {
  const draft = canvas.branch(canvas.rootOf(target.session), target.turn, mark)
  canvas.requested.set({ ...target, draft })
  canvas.host.layout.selectPanel(panel)
}

function Selection({ canvas, session, panel, readText, clearSelection, dismiss }: SelectionActionOwnerProps & {
  canvas: Canvas; session: SessionId; panel: MainPanelId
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
    consume={consume} ask={m => openBranch(canvas, panel, target, m)} />
}

function AnswerAction({ canvas, session, panel }: { canvas: Canvas; session: SessionId; panel: MainPanelId }) {
  const seat = useRef<HTMLSpanElement>(null)
  const marks = useSyncExternalStore(canvas.marks.subscribe, canvas.marks.getSnapshot)
  function owner() {
    const row = seat.current?.closest<HTMLElement>('[data-chat-turn]')
    if (!row) return
    const n = Number(row.dataset.chatTurn)
    return { row, n, target: source(canvas, session, n) }
  }
  useEffect(() => {
    const data = owner()
    if (!data) return
    const list = marks[data.target.turn]
    if (!list?.length) return
    const flow = data.row.closest('[data-chat-flow]')
    const selector = '[data-chat-flow-kind="assistant-step"][data-chat-turn="' + data.n + '"] [data-text-interaction-source]'
    const roots = Array.from(flow?.querySelectorAll<HTMLElement>(selector) ?? []).reverse()
    const groups = new Map<HTMLElement, Mark[]>()
    for (const mark of list) {
      const root = roots.find(r => matchingMark([mark], mark, r.textContent))
        ?? roots.find(r => locate(r.textContent, mark) >= 0)
      if (root) groups.set(root, [...(groups.get(root) ?? []), mark])
    }
    const cleanups = Array.from(groups, ([root, group]) => bindMarks(root, group, (anchor, e) => {
      canvas.markAction.set({ turn: data.target.turn, anchor, at: { x: e.clientX, y: e.clientY },
        ask: m => openBranch(canvas, panel, data.target, m) })
    }))
    return () => cleanups.forEach(clear => clear?.())
  }, [marks, canvas, session, panel])
  return <span ref={seat} className="ac-answer-action">
    <Tooltip label="在画布中定位" side="top" portal>
      <Button size="sm" aria-label="在画布中定位" onClick={() => {
        canvas.requested.set(owner()?.target ?? { session })
        canvas.host.layout.selectPanel(panel)
      }}><IconHubOutlineRegular size={15} /></Button>
    </Tooltip>
  </span>
}

export function registerChatActions(ctx: Context, canvas: Canvas, panel: MainPanelId) {
  ctx.slots.inject('conversation.input.left', () => ctx.slots.register(
    { name: 'conversation.input.left', id: 'adhdcanvas' },
    ({ inputActions }) => <NoteMenu canvas={canvas} onAdd={note =>
      inputActions.insertQuote(noteText(note), { label: '备注', title: '画布备注', body: note })} />,
  ))
  ctx.slots.inject('conversation.chat.selection-actions', () => ctx.slots.register(
    { name: 'conversation.chat.selection-actions', id: 'adhdcanvas' },
    ({ sessionId, readText, clearSelection, dismiss }) => <Selection canvas={canvas} session={sessionId}
      panel={panel} readText={readText} clearSelection={clearSelection} dismiss={dismiss} />,
  ))
  ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register(
    { name: 'conversation.chat.assistant-actions', id: 'adhdcanvas' },
    ({ sessionId }) => <AnswerAction canvas={canvas} session={sessionId} panel={panel} />,
  ))
}
