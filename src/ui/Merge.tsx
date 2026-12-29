import { PaperPreview } from './Paper.tsx'
import type { Canvas } from '../dsh/board.ts'
import { useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { estimate, move, type Material } from '../core/materials.ts'

export function Materials({ canvas, items, change, locked }: {
  canvas: Canvas
  items: Material[]; change: (items: Material[]) => void; locked: boolean
}) {
  const [open, show] = useState(false)
  const [work, update] = useState(items)
  function edit(index: number, text: string) {
    update(work.map((m, i) => i === index ? { ...m, text } : m))
  }
  const images = items.filter(m => m.paper?.image).length
  return <>
    <Button size="sm" disabled={locked} onClick={() => { update(items); show(true) }}>
      {items.length} 份引用 · {images ? images + ' 张图，请选视觉模型' : items.some(m => m.paper) ? '论文材料' : '约 +' + estimate(items) + ' tokens'} · 编辑
    </Button>
    {open && <Modal open title="汇合材料" closeLabel="关闭" onClose={() => show(false)}
      footer={<>
        <span>{work.some(m => m.paper) ? '将按所列顺序发送' : '引用约 ' + estimate(work) + ' tokens'}</span>
        <Button onClick={() => show(false)}>取消</Button>
        <Button variant="primary" disabled={work.some(m => !m.text.trim())} onClick={() => { change(work); show(false) }}>使用选中材料</Button>
      </>}>
      <div className="ac-materials" onKeyDown={e => { if (e.key !== 'Escape') e.stopPropagation() }}>
        <p>下列材料将按顺序附加到本次提问。</p>
        {work.map((m, i) => <section key={m.id}>
          <b>{i + 1} · {m.title}</b>
          <div>
            {!m.paper && <Button size="sm" onClick={() => edit(i, m.full)}>完整回答</Button>}
            {!m.paper && <Button size="sm" disabled={!m.marked} onClick={() => edit(i, m.marked)}>仅划线</Button>}
            <Button size="sm" aria-label="上移" disabled={!i} onClick={() => update(move(work,i,-1))}>↑</Button>
            <Button size="sm" aria-label="下移" disabled={i === work.length-1} onClick={() => update(move(work,i,1))}>↓</Button>
            <Button size="sm" onClick={() => update(work.filter(n => n !== m))}>移除</Button>
          </div>
          {m.paper ? <div className="ac-paper-zoom"><PaperPreview canvas={canvas} item={m.paper} big />{m.paper.note && <p>{m.paper.note}</p>}</div> : <textarea aria-label={'材料 ' + (i+1)} className="ac-mark-input" rows={4} value={m.text} onChange={e => edit(i,e.target.value)} />}
        </section>)}
      </div>
    </Modal>}
  </>
}
