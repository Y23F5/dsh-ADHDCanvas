import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  Button, IconChevronLeftOutlineRegular, IconHubOutlineRegular, IconPlusOutlineRegular,
  IconSearchOutlineRegular, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { currentSession, type SessionId } from '../dsh/contract.ts'
import { boardPreferences, type Canvas, type OpenRequest } from '../dsh/board.ts'
import { initialHistory } from '../dsh/feed.ts'
import { layout, pathTo, type Link } from '../core/graph.ts'
import type { Anchor } from '../core/quote.ts'
import { type Turn, type TurnId } from '../core/turn.ts'
import { useThreads } from './useThreads.ts'
import { CanvasMap } from './Map.tsx'
import { ReviewSwitch } from './Review.tsx'
import { Versions } from './Versions.tsx'
import { Reader } from './Reader.tsx'
import { Composer } from './Composer.tsx'

function Search({ turns, active, select }: { turns: Turn[]; active: Turn; select: (id: TurnId) => void }) {
  const [query, search] = useState('')
  const needle = query.trim().toLowerCase()
  const matches = useMemo(() => needle ? turns.filter(t =>
    (t.question + '\n' + t.answer).toLowerCase().includes(needle)) : [], [turns, needle])
  return <div className="ac-search">
    <IconSearchOutlineRegular size={15} />
    <input type="search" placeholder="查找节点" aria-label="查找节点" value={query} onChange={e => search(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Escape') search('')
        if (e.key === 'Enter' && matches.length) select(matches[(matches.findIndex(t => t.id === active.id) + 1) % matches.length]!.id)
      }} />
    {needle && <small>{matches.length}</small>}
    {needle && !!matches.length && <div className="ac-results">
      {matches.map(t => <button key={t.id} onClick={() => { select(t.id); search('') }}>{t.number} · {t.question}</button>)}
    </div>}
  </div>
}

function Board({ canvas, root, links, request, running, onFocus }: {
  canvas: Canvas
  root: SessionId
  links: Link[]
  request?: OpenRequest
  running: SessionId[]
  onFocus: (id: SessionId) => void
}) {
  const store = useMemo(() => boardPreferences(root), [root])
  const prefs = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [focus, focusOn] = useState<string>(() => request?.session ??
    links.find(l => prefs.selected?.startsWith(l.session + ':'))?.session ?? root)
  const [selected, choose] = useState(request?.turn ?? (request ? undefined : prefs.selected))
  const [jump, reveal] = useState(request?.quote)
  const [reading, read] = useState(!!request?.turn)
  const { histories, older } = useThreads(canvas.host, root, links, focus, running, request)
  const history = histories.get(focus) ?? initialHistory
  useEffect(() => {
    if (focus !== root && !links.some(l => l.session === focus)) {
      focusOn(root)
      choose(undefined)
    }
  }, [focus, root, links])
  const cards = useMemo(() => layout(root, links, new Map([...histories].map(([id, h]) => [id, h.turns]))),
    [root, links, histories])
  const reviews = useSyncExternalStore(canvas.reviews.state.subscribe, canvas.reviews.state.getSnapshot)
  const all = useMemo(() => [...cards.values()].map(c => {
    const revised = reviews[c.turn.id]?.revised
    return revised ? { ...c, turn: { ...c.turn, answer: revised } } : c
  }), [cards, reviews])
  useEffect(() => {
    for (const { turn } of cards.values()) canvas.reviews.load(turn)
  }, [canvas, cards])
  const turns = useMemo(() => all.map(c => c.turn), [all])
  const requested = selected && cards.get(selected)?.turn
  const locating = selected === request?.turn && !!selected && !requested && history.loading
  const active = requested || (locating ? undefined : history.turns.at(-1))
  const current = active && cards.get(active.id)
  const path = active ? pathTo(cards, active.id) : []
  const session = focus as SessionId
  useEffect(() => { onFocus(session) }, [session, onFocus])
  useEffect(() => {
    if (active && (!selected || selected === active.id) && store.getSnapshot().selected !== active.id)
      store.set({ ...store.getSnapshot(), selected: active.id })
  }, [active, selected, store])
  function select(id: TurnId, anchor?: Anchor) {
    reveal(anchor)
    const turn = cards.get(id)?.turn
    if (!turn) return
    focusOn(turn.session)
    choose(turn.id)
    read(true)
  }
  function sent(id: SessionId) {
    reveal(undefined)
    focusOn(id)
    choose(undefined)
    read(true)
  }
  const composer = <Composer key={active?.id ?? session} canvas={canvas} session={session} turn={active}
    leaf={active === history.turns.at(-1)} running={history.running} sent={sent} />
  return <div className="ac-body">
    <div className="ac-map">
      {all.length > 0 && <CanvasMap cards={all} active={active?.id} select={select} positions={prefs.positions}
        moved={(id, point) => store.set({ ...prefs, positions: { ...prefs.positions, [id]: point } })} />}
      <div className="ac-tools">
        {active && <Search turns={turns} active={active} select={select} />}
        {history.older && <Button size="sm" variant="outline" disabled={history.loading} onClick={() => void older(focus)}>加载更早对话</Button>}
      </div>
      {!active && !history.error && <div className="ac-empty">
        <IconHubOutlineRegular size={32} />
        {history.loading ? '读取会话…' : '在这个会话里提出第一个问题'}
        {!history.loading && composer}
      </div>}
      {selected && selected === request?.turn && !requested && !history.loading && !history.error &&
        <div className="ac-error" role="alert">这轮对话尚未载入</div>}
      {history.error && <div className="ac-error" role="alert">{history.error}</div>}
    </div>
    {active && current && reading && <Reader turn={active} canvas={canvas} jump={jump} quote={current.quote}
      tools={<Versions canvas={canvas} card={current} select={select} sent={sent} />}
      attempted={canvas.submitted.get(session)?.after === active.number - 1 ? canvas.submitted.get(session)?.text : undefined} previous={path.at(-2)?.turn}
      next={cards.get(current.children[0] ?? '')?.turn} select={select} close={() => read(false)}>
      {current.children.length > 1 && <nav aria-label="后续分支" className="ac-trail">
        {current.children.map(id => <button key={id} title={cards.get(id)?.turn.question}
          onClick={() => select(id)}>{cards.get(id)?.turn.question}</button>)}
      </nav>}
      {composer}
    </Reader>}
  </div>
}

export function CanvasPanel({ canvas }: { canvas: Canvas }) {
  const { host } = canvas
  const list = useSyncExternalStore(host.sessions.list.subscribe, host.sessions.list.getSnapshot)
  const links = useSyncExternalStore(canvas.links.subscribe, canvas.links.getSnapshot)
  const [request, open] = useState(() => canvas.requested.getSnapshot())
  const [focus, setFocus] = useState<SessionId>()
  const [busy, creating] = useState(false)
  const [error, report] = useState('')
  useEffect(() => {
    const receive = () => {
      const next = canvas.requested.getSnapshot()
      if (next) { open(next); canvas.requested.set(undefined) }
    }
    receive()
    return canvas.requested.subscribe(receive)
  }, [canvas])
  const [starting, pin] = useState(() => currentSession(list)?.id ?? list.ids[0])
  useEffect(() => {
    if (!starting || !list.byId[starting]) pin(currentSession(list)?.id ?? list.ids[0])
  }, [list, starting])
  const target = [request?.session, starting, list.ids[0]].find(id => id && list.byId[id])
  const root = target && (list.byId[canvas.rootOf(target)] ? canvas.rootOf(target) : target)
  const available = useMemo(() => new Set(list.ids), [list.ids])
  const lanes = useMemo(() => links.filter(l => l.root === root && available.has(l.session as SessionId)), [links, root, available])
  const running = useMemo(() => list.ids.filter(id => list.byId[id]?.running), [list])
  async function create() {
    creating(true)
    report('')
    try {
      const sessionId = await canvas.createInWorkspace(root)
      open({ session: sessionId })
    } catch (e) { report(String(e)) } finally { creating(false) }
  }
  return <section className="ac-panel" aria-label="会话画布">
    <header className="ac-heading">
      <Button size="sm" onClick={() => root ? host.uiWorkspace.openSession(focus ?? root) : host.layout.selectPanel(null)}>
        <IconChevronLeftOutlineRegular /> 对话
      </Button>
      <span className="ac-separator" /><strong>Canvas</strong>
      {root && <select aria-label="选择会话" value={root} onChange={e => open({ session: e.target.value as SessionId })}>
        {list.ids.filter(id => id === root || ((!list.byId[id]?.blank && !list.byId[id]?.parentId) &&
          (canvas.rootOf(id) === id || !available.has(canvas.rootOf(id))))).map(id =>
          <option key={id} value={id}>{list.byId[id]?.displayTitle}</option>)}
      </select>}
      <Tooltip label="新建画布" portal side="bottom">
        <Button size="sm" aria-label="新建画布" disabled={busy} onClick={() => void create()}><IconPlusOutlineRegular /></Button>
      </Tooltip>
      <ReviewSwitch canvas={canvas} />
    </header>
    {error && <div role="alert">{error}</div>}
    {root ? <Board canvas={canvas} key={root + ':' + (request?.turn ?? request?.session ?? '')} root={root} request={request} onFocus={setFocus} links={lanes} running={running} /> :
      <div className="ac-empty"><IconHubOutlineRegular size={32} />
        <Button variant="primary" disabled={busy} onClick={() => void create()}>新建对话</Button>
      </div>}
  </section>
}
