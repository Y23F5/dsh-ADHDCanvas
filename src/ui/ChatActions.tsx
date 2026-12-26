import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { SelectionActionOwnerProps } from '@deepseek-ai/dsh-message-quotes/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { Button, IconHubOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Canvas } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'
import { ownerOf } from '../core/graph.ts'
import { turnId } from '../core/turn.ts'
import { currentSelection, markText } from './ranges.ts'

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
  const marked = marks[target.turn]?.some(m => m.offset === anchor.offset && m.text === anchor.text)
  const consume = (ask: boolean) => {
    if (!readText()) { dismiss(); return }
    clearSelection()
    dismiss()
    if (!ask) return canvas.toggleMark(target.turn, anchor)
    const draft = canvas.branch(canvas.rootOf(target.session), target.turn, anchor)
    canvas.requested.set({ ...target, draft })
    canvas.host.layout.selectPanel(panel)
  }
  return <>
    <button type="button" className="ac-selection" onPointerDown={e => e.preventDefault()}
      onClick={() => consume(false)}>{marked ? '取消划线' : '划线'}</button>
    <button type="button" className="ac-selection" onPointerDown={e => e.preventDefault()}
      onClick={() => consume(true)}>Canvas 追问</button>
  </>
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
    const root = flow?.querySelectorAll<HTMLElement>(selector)
    if (root?.length) return markText(root[root.length - 1]!, list)
  }, [marks, canvas, session])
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
