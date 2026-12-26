import { useEffect, useState, useSyncExternalStore } from 'react'
import type { ModelDirectory } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { Button, IconChevronDownOutlineRegular, Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Host, SessionId } from '../dsh/contract.ts'
import type { ModelSelection } from '../dsh/models.ts'

function Choices({ directory, locked, report }: {
  directory: ModelDirectory
  locked: boolean
  report: (text: string) => void
}) {
  const { current, pending, status, groups, failures, error } = useSyncExternalStore(
    directory.store.subscribe, directory.store.getSnapshot)
  const [open, toggle] = useState(false)
  const [query, search] = useState('')
  const [effortOpen, effort] = useState(false)
  const routes = groups.flatMap(g => g.models.map(m => ({
    group: g, model: m, id: JSON.stringify([g.id, m.id]),
  })))
  const active = routes.find(r => r.group.id === current?.provider && r.model.id === current.model)
  const reasoning = active?.model.reasoning
  const level = reasoning?.efforts.find(e => e.id === (current?.reasoningEffort ?? reasoning.defaultEffort))
  const items: MenuEntry[] = []
  let groupId: string | undefined
  const filter = query.trim().toLowerCase()
  for (const route of routes) {
    const { group, model, id } = route
    if (filter && ![group.name, group.id, model.name, model.id].some(s => s.toLowerCase().includes(filter))) continue
    if (groupId !== group.id) {
      items.push({ type: 'label', id: 'provider-' + group.id, text: group.name })
      groupId = group.id
    }
    items.push({ id, label: model.name || model.id })
  }
  if (!filter && !routes.length) items.push({ id: 'empty', disabled: true,
    label: status === 'loading' ? '读取中…' : '请在 DSH 配置回答模型' })
  if (!filter && (error || failures.length)) items.push({ id: 'refresh', label: '重新读取模型' })

  async function save(next: ModelSelection) {
    report('')
    try {
      const result = await directory.select(next)
      if (!result.ok) report(result.error.message)
    } catch (e) { report(String(e)) }
  }
  const load = () => { void directory.load().catch(e => report(String(e))) }
  const close = () => { toggle(false); search('') }
  const label = pending ? '正在切换…' : active?.model.name || current?.model || '选择模型'
  const disabled = !!pending || locked
  return <>
    <Menu side="top" align="end" portal compact selection="check" open={open} onClose={close}
      items={items} selectedId={active?.id} maxVisibleRows={10} className="ac-model-menu"
      search={routes.length > 7 ? { label: '搜索模型', value: query, onChange: search, emptyMessage: '没有匹配的模型' } : undefined}
      onSelect={id => {
        close()
        if (id === 'refresh') return load()
        const route = routes.find(r => r.id === id)
        if (route && route !== active) void save({ provider: route.group.id, model: route.model.id })
      }}
      anchor={<Button size="sm" aria-haspopup="menu" aria-expanded={open} aria-label={'回答模型 · ' + label}
        title={current ? current.provider + ' / ' + current.model : label} disabled={disabled}
        onClick={() => { if (open) close(); else { load(); toggle(true) } }}>
        <span>{label}</span><IconChevronDownOutlineRegular />
      </Button>} />
    {reasoning && reasoning.efforts.length > 0 && current && <Menu side="top" align="end" portal compact
      selection="check" open={effortOpen} onClose={() => effort(false)} selectedId={level?.id}
      items={reasoning.efforts.map(e => ({ id: e.id, label: e.name }))}
      onSelect={id => { effort(false); void save({ ...current, reasoningEffort: id }) }}
      anchor={<Button size="sm" disabled={disabled} aria-label="思考强度" onClick={() => effort(!effortOpen)}>
        {level?.name ?? '思考强度'}
      </Button>} />}
  </>
}

export function ModelMenu({ host, session, locked, report }: {
  host: Host
  session: SessionId
  locked: boolean
  report: (text: string) => void
}) {
  const [directory, ready] = useState<ModelDirectory>()
  useEffect(() => {
    const ref = host.sessions.retain(session, { source: 'adhdCanvas' })
    let live = true
    void ref.ready.then(() => {
      if (!live) return
      const dir = host.modelDirectories.directoryFor(session)
      ready(dir)
      return dir.load()
    }).catch(e => { if (live) report(String(e)) })
    return () => { live = false; ref.release() }
  }, [host, session, report])
  return directory ? <Choices directory={directory} locked={locked} report={report} /> : null
}
