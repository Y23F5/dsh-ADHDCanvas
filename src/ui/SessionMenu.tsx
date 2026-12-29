import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, IconChevronDownOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Host, SessionId } from '../dsh/contract.ts'
import type { Link } from '../core/graph.ts'

const display = (title:string) => title.replace(/^#{1,6}\s+/, '')
const timestamp = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function SessionMenu({ host, list, links, current, select, hasMaterials }: {
  hasMaterials: (id: string) => boolean
  host: Host
  list: SessionListState
  links: Link[]
  current: SessionId
  select: (id: SessionId) => void
}) {
  const [open, toggle] = useState(false)
  const [query, search] = useState('')
  const workspace = host.workspaces.list
  const subscribe = useCallback((changed: () => void) => workspace.subscribe(changed), [workspace])
  const spaces = useSyncExternalStore(subscribe, () => workspace.getSnapshot())
  const names = useMemo(() => {
    const result = new Map<string, string>()
    for (const space of spaces.items) for (const id of space.sessionIds) result.set(id, space.title)
    return result
  }, [spaces])
  const nested = useMemo(() => new Set(links.filter(l => list.byId[l.root as SessionId]).map(l => l.session)), [links, list.byId])
  const archived = useMemo(() => new Set(spaces.archivedSessionIds), [spaces])
  const title = display(list.byId[current]?.displayTitle ?? '选择会话')
  const filter = query.trim().toLowerCase()
  const close = () => { toggle(false); search('') }
  const items = open ? list.ids.flatMap(id => {
    const row = list.byId[id]!
    if (id !== current && ((row.blank && !hasMaterials(id)) || archived.has(id) || nested.has(id) || row.origin === 'side' || row.origin === 'subagent')) return []
    const space = names.get(id)
    if (filter && ![space, row.displayTitle, id].some(s => s?.toLowerCase().includes(filter))) return []
    const detail = timestamp.format(row.updatedAt)
    return [{ id, label: <span className="ac-session-label" title={row.displayTitle}>
      <span>{display(row.displayTitle)}</span><small>{space && <span>{space}</span>}{detail}</small>
    </span> }]
  }) : []
  return <Menu portal compact side="bottom" align="start" className="ac-session-menu"
    open={open} onClose={close} selectedId={current} selection="check" items={items} maxVisibleRows={9}
    search={{ value: query, onChange: search, label: '搜索会话或工作区', emptyMessage: '没有匹配的会话' }}
    onSelect={id => { close(); if (id !== current) select(id as SessionId) }}
    anchor={<Button size="sm" title={title} aria-label={'选择会话 · ' + title} aria-haspopup="menu"
      aria-expanded={open} onClick={() => open ? close() : toggle(true)}>
      <span>{title}</span><IconChevronDownOutlineRegular />
    </Button>} />
}
