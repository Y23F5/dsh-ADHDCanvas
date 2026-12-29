import { useEffect, useState, useSyncExternalStore } from 'react'
import { Handle, Position } from '@xyflow/react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Canvas, Note } from '../dsh/board.ts'
import type { PaperRef, Resolved } from '../dsh/paper.ts'

export function PaperPreview({ canvas, item, big = false }: { canvas: Canvas; item: PaperRef; big?: boolean }) {
  const registry = canvas.sources.registry
  const adapter = useSyncExternalStore(registry.subscribe, registry.getSnapshot).find(s => s.key === item.provider)?.materials
  const [value, show] = useState<Resolved>()
  const [error, report] = useState('')
  useEffect(() => {
    let active = true
    show(undefined)
    report('')
    if (adapter) void adapter.resolve(item, big ? 'original' : 'preview').then(v => {
      if (active) show(v)
    }, e => { if (active) report(e.message) })
    return () => { active = false }
  }, [adapter, item, big])
  if (!adapter) return <span>请启用论文阅读插件</span>
  if (error) return <span role="alert">{error}</span>
  if (!value) return <span>正在读取第 {item.page} 页…</span>
  if (!value.url) return <span>{value.text}</span>
  return <img src={value.url} alt={item.label} draggable={false} />
}

export function PaperCard({ canvas, note, rank, toggle, remove, ask }: {
  canvas: Canvas; note: Note; rank: number; toggle: () => void; remove: () => void; ask: () => void
}) {
  const item = note.paper!
  const [open, view] = useState(false)
  const [error, report] = useState('')
  const registry = canvas.sources.registry
  const adapter = useSyncExternalStore(registry.subscribe, registry.getSnapshot).find(s => s.key === item.provider)?.materials
  const label = '第 ' + item.page + ' 页 · ' + item.label
  const locate = () => void adapter?.locate(item).catch(e => report(e.message))
  return <div className="ac-paper-card" data-picked={rank || undefined}
    onClick={e => { e.stopPropagation(); if (e.ctrlKey || e.metaKey) toggle() }}>
    <Handle type="source" position={Position.Right} />
    <div className="ac-meta"><span title={item.title}>{item.title}</span>
      <Button className="nodrag" size="sm" aria-label="从画布移除材料" title="从画布移除" onClick={remove}>×</Button>
    </div>
    <button type="button" className="ac-paper-thumb nodrag nopan" title="查看材料"
      onClick={e => { if (!e.ctrlKey && !e.metaKey) view(true) }}>
      <PaperPreview canvas={canvas} item={item} />
    </button>
    {note.text && <span className="ac-paper-remark" title={note.text}>{note.text}</span>}
    <div className="ac-paper-actions nodrag nopan" onClick={e => e.stopPropagation()}>
      <button className="ac-origin" disabled={!adapter} title="回到原文" onClick={locate}>{label} ↗</button>
      <Button size="sm" aria-label="选择材料" aria-pressed={!!rank} onClick={toggle}>{rank || '选择'}</Button>
      <Button size="sm" disabled={!adapter} onClick={ask}>提问</Button>
    </div>
    {error && <span role="alert" onClick={() => report('')}>{error}</span>}
    {open && <Modal open title={label} closeLabel="关闭" onClose={() => view(false)}
      footer={<><Button disabled={!adapter} onClick={locate}>回到原文 ↗</Button>
        <Button variant="primary" disabled={!adapter} onClick={() => { view(false); ask() }}>提问</Button></>}>
      <div className="ac-paper-zoom nodrag nowheel nopan">
        <p>{item.title}</p><PaperPreview canvas={canvas} item={item} big />
        {note.text && <p>{note.text}</p>}
        {error && <span role="alert">{error}</span>}
      </div>
    </Modal>}
  </div>
}
