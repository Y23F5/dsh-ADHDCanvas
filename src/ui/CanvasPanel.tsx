import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Button, IconChevronLeftOutlineRegular, IconHubOutlineRegular, IconSearchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { currentSession, type Host, type SessionId } from '../dsh/contract.ts'
import { Feed, initialHistory } from '../dsh/feed.ts'
import { timeline, type Point } from '../core/graph.ts'
import { CanvasMap } from './Map.tsx'
import { Reader } from './Reader.tsx'

function Board({ host, id }: { host: Host; id: SessionId }) {
  const [history, update] = useState(initialHistory)
  const [selected, setSelected] = useState<string>()
  const [reading, setReading] = useState(false)
  const [positions, setPositions] = useState<Record<string, Point>>({})
  const [query, search] = useState('')
  const feed = useRef<Feed>(undefined)
  useEffect(() => {
    const instance = new Feed(host, id, update)
    feed.current = instance
    return () => instance.dispose()
  }, [host, id])
  const cards = useMemo(() => timeline(history.turns), [history.turns])
  const { turns } = history
  const active = turns.find(t => t.id === selected) ?? turns.at(-1)
  const index = active ? turns.indexOf(active) : -1
  const select = (key: string) => { setSelected(key); setReading(true) }
  const matches = query.trim() && turns.filter(t => (t.question + '\n' + t.answer).toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <div className="ac-body" data-reading={reading || undefined}>
      <div className="ac-map">
        {active && <CanvasMap cards={cards} active={active.id} select={select} positions={positions}
          moved={(key, p) => setPositions(all => ({ ...all, [key]: p }))} />}
        <div className="ac-tools">
          {history.older && <Button size="sm" variant="outline" disabled={history.loading} onClick={() => void feed.current?.older()}>加载更早对话</Button>}
          {active && <div className="ac-search">
            <IconSearchOutlineRegular size={15} />
            <input type="search" placeholder="查找节点" aria-label="查找节点" value={query} onChange={e => search(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') search('')
                if (e.key === 'Enter' && matches && matches.length) select(matches[(matches.indexOf(active) + 1) % matches.length]!.id)
              }} />
            {matches && <small>{matches.length}</small>}
            {matches && !!matches.length && <div className="ac-results">
              {matches.map(t => <button key={t.id} onClick={() => { select(t.id); search('') }}>{t.number} · {t.question}</button>)}
            </div>}
          </div>}
        </div>
        {!active && !history.error && <div className="ac-empty">
          <IconHubOutlineRegular size={32} />
          {history.loading ? '读取会话…' : '在这个会话里提出第一个问题'}
          {!history.loading && <Button variant="outline" onClick={() => host.uiWorkspace.openSession(id)}>打开对话</Button>}
        </div>}
        {history.error && <div className="ac-error" role="alert">{history.error}</div>}
      </div>
      {active && reading && <Reader turn={active} previous={turns[index - 1]} next={turns[index + 1]} select={select} close={() => setReading(false)} />}
    </div>
  </>
}

export function CanvasPanel({ host }: { host: Host }) {
  const list = useSyncExternalStore(host.sessions.list.subscribe, host.sessions.list.getSnapshot)
  const [chosen, setChosen] = useState<SessionId>()
  const current = chosen && list.byId[chosen] || currentSession(list) || (list.ids[0] ? list.byId[list.ids[0]] : undefined)
  return <section className="ac-panel" aria-label="会话画布">
    <header className="ac-heading">
      <Button size="sm" onClick={() => current ? host.uiWorkspace.openSession(current.id) : host.layout.selectPanel(null)}>
        <IconChevronLeftOutlineRegular /> 对话
      </Button>
      <span className="ac-separator" /><strong>Canvas</strong>
      {current && <select aria-label="选择会话" value={current.id} onChange={e => setChosen(e.target.value as SessionId)}>
        {list.ids.map(id => <option key={id} value={id}>{list.byId[id]?.displayTitle}</option>)}
      </select>}
    </header>
    {current ? <Board host={host} key={current.id} id={current.id} /> :
      <div className="ac-empty"><IconHubOutlineRegular size={32} />
        <Button variant="primary" onClick={() => host.uiWorkspace.startSession()}>新建对话</Button>
      </div>}
  </section>
}
