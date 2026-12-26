import { useState, useSyncExternalStore } from 'react'
import { Button, IconListPenOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ownerOf } from '../core/graph.ts'
import type { Canvas } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'

type Props = {
  canvas: Canvas
  onAdd: (text: string) => boolean
  attached?: string[]
  disabled?: boolean
}

export function NoteMenu({ canvas, attached, disabled, onAdd }: Props) {
  const marks = useSyncExternalStore(canvas.marks.subscribe, canvas.marks.getSnapshot)
  const [open, toggle] = useState(false)
  const [query, search] = useState('')
  const [error, failed] = useState(false)
  const close = () => { toggle(false); search('') }
  const filter = query.trim().toLowerCase()
  if (!Object.values(marks).some(list => list.some(m => m.note))) return null
  const sessions = canvas.host.sessions.list.getSnapshot().byId
  const choices = open ? Object.entries(marks).flatMap(([turn, list]) => {
    const title = sessions[ownerOf(turn) as SessionId]?.displayTitle
    return list.flatMap(({ note, text }) => {
      if (!note || (filter && ![note, text, title].some(s => s?.toLowerCase().includes(filter)))) return []
      return [{ note, text, title }]
    })
  }) : []
  return <>
    <Menu portal compact side="top" align="start" open={open} onClose={close} maxVisibleRows={6}
      search={{ label: '搜索备注、原句或会话', value: query, onChange: search, emptyMessage: '没有匹配的备注' }}
      items={choices.map(({ note, text, title }, index) => {
        const added = attached?.includes(note)
        return { id: String(index), disabled: added, label: <span className="ac-note-option" title={note}>
          <span>{note}</span><small>{added ? '已添加' : title || '原句'} · {text}</small>
        </span> }
      })}
      onSelect={id => {
        const entry = choices[Number(id)]
        if (entry) failed(!onAdd(entry.note))
        close()
      }}
      anchor={<Button size="sm" aria-label="添加备注" title="添加备注" disabled={disabled}
        aria-haspopup="menu" aria-expanded={open} onClick={() => { failed(false); open ? close() : toggle(true) }}>
        <IconListPenOutlineRegular size={16} />{attached && '备注'}
      </Button>} />
    {error && <span role="alert">输入框暂时无法添加备注</span>}
  </>
}
