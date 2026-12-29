import { createContext, memo, useContext, useState } from 'react'
import { Button, IconBranchOutlineRegular, IconListPenOutlineRegular, IconTrashOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { PaperCard } from './Paper.tsx'
import type { Canvas, Note } from '../dsh/board.ts'

export type NoteNode = Node<{ note: Note; editing: boolean; rank: number }, 'note'>
export const NoteContext = createContext<{
  canvas: Canvas
  toggle: (id: string) => void
  update: (note: Note, remove?: boolean) => void
  ask: (note: Note) => void
  select: (id: string, anchor?: Note['quote']) => void
} | null>(null)

export const Sticky = memo(function Sticky({ data: { note, editing, rank } }: NodeProps<NoteNode>) {
  const actions = useContext(NoteContext)!
  const [confirm, askDelete] = useState(false)
  if (note.paper) return <PaperCard canvas={actions.canvas} note={note} rank={rank}
    toggle={() => actions.toggle(note.id)} ask={() => actions.ask(note)} remove={() => actions.update(note, true)} />
  return <div className="ac-note" onClick={e => e.stopPropagation()}>
    {note.from && <Handle type="target" position={Position.Left} />}
    <div className="ac-meta"><IconListPenOutlineRegular size={16} />{note.quote ? '待提问' : '便签'}
      {note.from && <Button className="nodrag" size="sm" onClick={() => actions.select(note.from!, note.quote)}>回到来源</Button>}
    </div>
    {note.quote && <button className="ac-pending-quote nodrag nopan" title={note.quote.text}
      onClick={() => note.from && actions.select(note.from, note.quote)}>{note.quote.text}</button>}
    <textarea autoFocus={editing} value={note.text} aria-label="便签内容"
      className="nodrag nopan nowheel" placeholder="记下想法，稍后再问…"
      onChange={e => actions.update({ ...note, text: e.target.value })} />
    <div className="ac-note-actions nodrag nopan">
      {confirm ? <>
        <Button size="sm" onClick={() => askDelete(false)}>保留</Button>
        <Button size="sm" onClick={() => actions.update(note, true)}>确认删除</Button>
      </> : <>
        <Button size="sm" aria-label="删除便签" onClick={() => note.text ? askDelete(true) : actions.update(note, true)}>
          <IconTrashOutlineRegular />
        </Button>
        <Button size="sm" title="把内容带入提问框" disabled={!note.text.trim() && !note.quote} onClick={() => actions.ask(note)}>
          <IconBranchOutlineRegular />{note.quote ? '继续提问' : '转为提问'}
        </Button>
      </>}
    </div>
  </div>
})
