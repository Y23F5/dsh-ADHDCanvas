import { useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { estimate, move, type Material } from '../core/materials.ts'

export function Materials({ items, change, locked }: {
  items: Material[]; change: (items: Material[]) => void; locked: boolean
}) {
  const [open, show] = useState(false)
  const [work, update] = useState(items)
  function edit(index: number, text: string) {
    update(work.map((m, i) => i === index ? { ...m, text } : m))
  }
  return <>
    <Button size="sm" disabled={locked} onClick={() => { update(items); show(true) }}>
      {items.length} 份引用 · 约 +{estimate(items)} tokens · 编辑
    </Button>
    {open && <Modal open title="汇合材料" closeLabel="关闭" onClose={() => show(false)}
      footer={<>
        <span>引用约 {estimate(work)} tokens</span>
        <Button onClick={() => show(false)}>取消</Button>
        <Button variant="primary" disabled={work.some(m => !m.text.trim())} onClick={() => { change(work); show(false) }}>使用选中材料</Button>
      </>}>
      <div className="ac-materials" onKeyDown={e => { if (e.key !== 'Escape') e.stopPropagation() }}>
        <p>会话沿提问节点继续。下列引文按顺序附加，可直接编辑。</p>
        {work.map((m, i) => <section key={m.id}>
          <b>{i + 1} · {m.title}</b>
          <div>
            <Button size="sm" onClick={() => edit(i, m.full)}>完整回答</Button>
            <Button size="sm" disabled={!m.marked} onClick={() => edit(i, m.marked)}>仅划线</Button>
            <Button size="sm" aria-label="上移" disabled={!i} onClick={() => update(move(work,i,-1))}>↑</Button>
            <Button size="sm" aria-label="下移" disabled={i === work.length-1} onClick={() => update(move(work,i,1))}>↓</Button>
            <Button size="sm" onClick={() => update(work.filter(n => n !== m))}>移除</Button>
          </div>
          <textarea aria-label={'材料 ' + (i+1)} className="ac-mark-input" rows={4} value={m.text} onChange={e => edit(i,e.target.value)} />
        </section>)}
      </div>
    </Modal>}
  </>
}
