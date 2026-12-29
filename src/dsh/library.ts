import type { Canvas, Note } from './board.ts'
import type { SessionId } from './contract.ts'
import type { PaperRef } from './paper.ts'

export function materialsAPI(canvas: Canvas) {
  const { host, storage } = canvas
  function destinations() {
    const list = host.sessions.list.getSnapshot()
    const spaces = host.workspaces.list.getSnapshot()
    const archived = new Set(spaces.archivedSessionIds)
    return list.ids.flatMap(id => {
      const row = list.byId[id]!
      if (archived.has(id) || row.origin === 'side' || row.origin === 'subagent' ||
          (canvas.rootOf(id) !== id && list.byId[canvas.rootOf(id)])) return []
      const workspace = spaces.items.find(w => w.sessionIds.includes(id))?.title
      return [{ id, title: row.displayTitle || '新会话', workspace, collected: storage.hasMaterials(id) }]
    })
  }

  async function addMaterials(refs: PaperRef[], destination?: string) {
    const status = storage.status.getSnapshot()
    if (!status.ready || status.error) throw Error(status.error || '画布正在加载，请稍后重试')
    if (!refs.length) throw Error('请选择材料')
    if (destination && !destinations().some(d => d.id === destination)) throw Error('请重新选择画布')
    const session = destination as SessionId || await canvas.createInWorkspace()
    if (!destination) {
      const title = Array.from('论文 · ' + refs[0]!.title).slice(0, 64).join('')
      await host.sessions.using(session, {source:'adhdCanvas'}, async ref => {
        const { session: current } = await ref.ready
        await current.rename(title)
      })
    }
    const board = storage.board(session)
    const p = board.getSnapshot()
    const notes: Note[] = [...(p.notes ?? [])]
    let selected: string | undefined
    for (const paper of refs) {
      const old = notes.find(n => n.paper?.provider === paper.provider && n.paper.version === paper.version &&
        n.paper.source === paper.source && n.paper.note === paper.note)
      const id = old?.id ?? 'paper-' + crypto.randomUUID()
      if (!old) notes.push({ id, paper, text: paper.note ?? '' })
      selected ??= id
    }
    if (notes.length !== p.notes?.length) board.set({ ...p, notes })
    canvas.open({ session, material: selected })
    return session
  }
  return { destinations, addMaterials }
}

export function adapterFor(canvas: Canvas, ref: PaperRef) {
  const adapter = canvas.sources.registry.getSnapshot().find(s => s.key === ref.provider)?.materials
  if (!adapter) throw Error('请启用材料来源插件后重试')
  return adapter
}
