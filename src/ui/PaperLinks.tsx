import { useState, useSyncExternalStore } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { ownerOf } from '../core/graph.ts'
import type { Turn } from '../core/turn.ts'
import type { Canvas } from '../dsh/board.ts'
import { adapterFor } from '../dsh/library.ts'
import type { PaperRef } from '../dsh/paper.ts'

type Excerpt = { turn: string; text: string; items: PaperRef[] }

export function usePapers(canvas: Canvas, turn: string) {
  const links = useSyncExternalStore(canvas.links.subscribe, canvas.links.getSnapshot)
  const root = links.find(link => link.session === ownerOf(turn))?.root ?? ownerOf(turn)
  const store = canvas.storage.board(root)
  const prefs = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const materials = new Map(prefs.notes?.filter(n => n.paper).map(n => [n.id, n.paper!]))
  const cited = (prefs.inputs?.[turn] ?? []).flatMap((id, i) => {
    const item = materials.get(id)
    return item ? [{item, index:i + 1}] : []
  })
  return { cited, choices: cited.length ? cited.map(c => c.item) : Array.from(materials.values()) }
}

export function PaperLinks({ canvas, turn }: { canvas: Canvas; turn: Turn }) {
  const { cited, choices } = usePapers(canvas, turn.id)
  const [error, report] = useState('')
  async function go(item: PaperRef) {
    report('')
    try { await adapterFor(canvas, item).locate(item) }
    catch (e) { report(e instanceof Error ? e.message : String(e)) }
  }
  if (!choices.length) return null
  return <div className="ac-paper-links">
    {cited.map(({item, index}) => <button key={index} type="button" className="ac-origin" title={'材料 ' + index + ' · ' + item.title}
      onClick={() => void go(item)}>第 {item.page} 页 · {item.label} ↗</button>)}
    {turn.state === 'done' && turn.answer && <Button size="sm" title="也可选中回答中的一句摘到论文"
      onClick={() => canvas.excerpt.set({turn:turn.id,text:turn.answer,items:choices})}>摘到论文</Button>}
    {error && <span role="alert">{error}</span>}
  </div>
}

export function PaperPin({ canvas }: { canvas: Canvas }) {
  const excerpt = useSyncExternalStore(canvas.excerpt.subscribe, canvas.excerpt.getSnapshot)
  return excerpt && <ChoosePaper canvas={canvas} excerpt={excerpt} />
}

function ChoosePaper({ canvas, excerpt }: { canvas: Canvas; excerpt: Excerpt }) {
  const { items, turn, text } = excerpt
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const groups = new Map<string, PaperRef[]>()
  for (const item of items) {
    const key = JSON.stringify([item.provider,item.version])
    const refs = groups.get(key) ?? []
    if (!refs.some(r => r.source === item.source)) refs.push(item)
    groups.set(key, refs)
  }
  const [selected, select] = useState(() => groups.size === 1 ? [...groups.values()][0]! : [])
  const close = () => canvas.excerpt.set(undefined)
  async function save() {
    if (busy || !selected.length) return
    wait(true)
    report('')
    try {
      const at = { session: ownerOf(turn), turn: Number(turn.slice(turn.lastIndexOf(':') + 1)) }
      await adapterFor(canvas, selected[0]!).pin(selected, at, text)
      close()
    } catch (e) {
      report(e instanceof Error ? e.message : String(e))
      wait(false)
    }
  }
  return <Modal open title="摘到论文" closeLabel="关闭" onClose={() => { if (!busy) close() }}
    footer={<><Button disabled={busy} onClick={close}>取消</Button>
      <Button variant="primary" disabled={busy || !selected.length} onClick={() => void save()}>{busy ? '保存中…' : '保存到批注'}</Button></>}>
    <div className="ac-pin-paper">
      <blockquote>{text}</blockquote>
      <p>选择一篇论文，勾选要关联的原文位置。</p>
      {[...groups].map(([key, refs]) => {
        const active = selected.some(s => refs.includes(s))
        return <section key={key}>
          <button type="button" title={refs[0]!.title} disabled={busy} onClick={() => select(refs)}>{refs[0]!.title}</button>
          {refs.map(r => <label key={r.source}>
            <input type="checkbox" disabled={busy} checked={selected.includes(r)}
              onChange={e => select(e.target.checked ? (active ? [...selected, r] : [r]) : selected.filter(x => x !== r))} />
            第 {r.page} 页 · {r.label}
          </label>)}
        </section>
      })}
      {error && <p role="alert">{error}</p>}
    </div>
  </Modal>
}
