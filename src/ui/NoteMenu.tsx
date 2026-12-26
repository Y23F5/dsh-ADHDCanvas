import { useState, useSyncExternalStore } from 'react'
import { Button, IconListPenOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ownerOf } from '../core/graph.ts'
import { annotationText, pendingAnnotations, type Annotation } from '../core/annotation.ts'
import type { Canvas } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'

type Props = {
  canvas: Canvas
  onAdd: (text: string) => boolean
  attached?: string[]
  disabled?: boolean
  session?: SessionId
  quote?: string
}

export function NoteMenu({ canvas, attached, disabled, onAdd, session, quote }: Props) {
  const marks = useSyncExternalStore(canvas.marks.subscribe, canvas.marks.getSnapshot)
  const [open, toggle] = useState(false)
  const [query, search] = useState('')
  const [error, failed] = useState(false)
  const [pending, populate] = useState<Annotation[]>([])
  const close = () => { toggle(false); search(''); populate([]) }
  function show() {
    if (open) return close()
    failed(false)
    populate(session ? pendingAnnotations(session, key => localStorage.getItem(key)) : [])
    toggle(true)
  }
  const filter = query.trim().toLowerCase()
  if (!session && !Object.values(marks).some(list => list.some(m => m.note))) return null
  const sessions = canvas.host.sessions.list.getSnapshot().byId
  const saved = open ? Object.entries(marks).flatMap(([turn, list]) => {
    const title = sessions[ownerOf(turn) as SessionId]?.displayTitle
    return list.flatMap(({ note, text }) => {
      if (!note) return []
      return [{ note, label: note, text, title }]
    })
  }) : []
  const imported = pending.map(item => ({
    note: annotationText(item, quote), label: item.note || item.text, text: item.text,
    title: item.path ? '批注 · ' + item.path : 'DSH 批注',
  }))
  const choices = [...imported, ...saved].filter(item => !filter ||
    [item.note, item.text, item.title].some(s => s?.toLowerCase().includes(filter)))
  return <>
    <Menu portal side="top" align="start" open={open} onClose={close} maxVisibleRows={6} listClassName="ac-note-options"
      search={{ label: '搜索备注、原句或会话', value: query, onChange: search,
        emptyMessage: filter ? '没有匹配的备注' : '选中回答里的文字，即可添加备注' }}
      items={choices.map(({ note, label, text, title }, index) => {
        const added = attached?.includes(note)
        return { id: String(index), disabled: added, label: <span className="ac-note-option" title={note}>
          <span>{label}</span><small>{added ? '已添加' : title || '原句'} · {text}</small>
        </span> }
      })}
      onSelect={id => {
        const entry = choices[Number(id)]
        if (entry) failed(!onAdd(entry.note))
        close()
      }}
      anchor={<Button size="sm" aria-label="添加备注" title="添加备注" disabled={disabled}
        aria-haspopup="menu" aria-expanded={open} onClick={show}>
        <IconListPenOutlineRegular size={16} />{attached && '备注'}
      </Button>} />
    {error && <span role="alert">输入框暂时无法添加备注</span>}
  </>
}
