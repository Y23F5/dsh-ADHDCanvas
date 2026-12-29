import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Button, IconChevronLeftOutlineRegular, IconHubOutlineRegular, IconPlusOutlineRegular,
  IconSearchOutlineRegular, IconListPenOutlineRegular, Tooltip, Menu, IconPinOutlineRegular, IconBranchOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { currentSession, type SessionId } from '../dsh/contract.ts'
import type { Canvas, Draft, OpenRequest, Note } from '../dsh/board.ts'
import { initialHistory } from '../dsh/feed.ts'
import { canFollow, draftReply, draftSize, expandedSize, layout, ownerOf, pathTo, projectMap, type Link, type Size } from '../core/graph.ts'
import { type Anchor, type Mark, separateQuestion } from '../core/quote.ts'
import { preview, type Turn, type TurnId } from '../core/turn.ts'
import { SessionMenu } from './SessionMenu.tsx'
import { useThreads } from './useThreads.ts'
import { CanvasMap } from './Map.tsx'
import { ReviewSwitch } from './Review.tsx'
import { Versions } from './Versions.tsx'
import { location as rememberPlace, resume, type Place } from './return.ts'
import { Carry, CarryContext, type Picked } from './Carry.tsx'
import { detach, type Extract, type Destination } from '../core/extracts.ts'
import { Original } from './Original.tsx'
import { articleFor } from '../core/reading.ts'
import { Reader } from './Reader.tsx'
import { type Material } from '../core/materials.ts'
import { Composer } from './Composer.tsx'

const none: TurnId[] = []
const emptyNotes: Note[] = []
const emptyExtracts: Extract[] = []

function Branches({ label, ids, select }: { label: (id: TurnId) => string; ids: TurnId[]; select: (id: TurnId) => void }) {
  const [open, toggle] = useState(false)
  const items = ids.map(id => ({ id, label: label(id) }))
  return <nav aria-label="后续分支" className="ac-trail">
    {items.slice(0, 2).map(({ id, label }) =>
      <button key={id} className="ac-path" title={label} onClick={() => select(id)}>{label}</button>)}
    {items.length > 2 && <Menu portal compact side="top" align="end"
      items={items} open={open} onClose={() => toggle(false)} maxVisibleRows={8}
      onSelect={id => { toggle(false); select(id) }}
      anchor={<Button size="sm" aria-label="全部后续分支" onClick={() => toggle(!open)}>
        <IconBranchOutlineRegular />全部 {items.length}
      </Button>} />}
  </nav>
}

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
        if (e.key === 'Enter' && matches.length && !e.nativeEvent.isComposing) {
          select(matches[(matches.findIndex(t => t.id === active.id) + 1) % matches.length]!.id)
          search('')
        }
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
  const store = canvas.storage.board(root)
  const prefs = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [focus, focusOn] = useState<string>(() => request?.session ??
    links.find(l => prefs.selected?.startsWith(l.session + ':'))?.session ?? root)
  const [selected, choose] = useState(request?.turn ?? (request ? undefined : prefs.selected))
  const [pathFocus, setPathFocus] = useState(false)
  const [picked, pick] = useState<string[]>([])
  const toggle = useCallback((id: string) => pick(ids => ids.includes(id) ? ids.filter(k => k !== id) : [...ids,id]), [])
  const [laterOpen, later] = useState(false)
  const parked = useMemo(() => prefs.notes?.filter(n => n.quote) ?? emptyNotes, [prefs.notes])
  const [pinsOpen, openPins] = useState(false)
  const [editing, editNote] = useState<string | undefined>(request?.material)
  const [basket, showBasket] = useState<Material[]>(() => canvas.baskets.get(root) ?? [])
  const setBasket = useCallback((change: Material[] | ((items:Material[]) => Material[])) => {
    const items = typeof change === 'function' ? change(canvas.baskets.get(root) ?? []) : change
    if (items.length) canvas.baskets.set(root, items)
    else canvas.baskets.delete(root)
    showBasket(items)
  }, [root, canvas])
  const [composing, compose] = useState<Note>()
  const body = useRef<HTMLDivElement>(null)
  const camera = useRef<Place['camera']>(undefined)
  const [articleId, articleAt] = useState<string>()
  const [book, keep] = useState<string>()
  const [pickedText, capture] = useState<Picked>()
  const [nodeJump, centerNode] = useState<{ turn:string; article:string } | undefined>(() =>
    request?.turn && request.locateFrom ? {turn:request.turn, article:request.locateFrom} : undefined)
  const [articleJump, pointAt] = useState<Destination>()
  const [showVersion, versionAt] = useState<Extract['version']>()
  const [restoring, restore] = useState<Place>()
  const [trail, stack] = useState<Place[]>(() => {
    const draft = canvas.branches.getSnapshot().find(d => d.id === request?.draft)
    return draft?.quote ? [{turn:draft.from,view:'reader',draft:draft.id,anchor:draft.quote,expanded:[]}] : []
  })
  const [jump, reveal] = useState<Anchor>()
  const [reading, read] = useState(!!request?.turn && !request.draft && !request.locateFrom)
  const [newDraft, locateDraft] = useState(request?.draft)
  const focused = useCallback(() => locateDraft(undefined), [])
  const branches = useSyncExternalStore(canvas.branches.subscribe, canvas.branches.getSnapshot)
  // Keep sources live so the first send from an open draft advances the other drafts.
  const live = useMemo(() => [...running, ...branches.flatMap(d =>
    d.root === root ? [d.target ?? ownerOf(d.from)] : [])], [branches, running, root])
  const { histories, older } = useThreads(canvas.host, root, links, focus, live, prefs.history, request)
  const history = histories.get(focus) ?? initialHistory
  useEffect(() => {
    if (focus !== root && !links.some(l => l.session === focus)) {
      focusOn(root)
      choose(undefined)
    }
  }, [focus, root, links])
  const cards = useMemo(() => layout(root, links, new Map([...histories].map(([id, h]) => [id, h.turns])), prefs.quotes),
    [root, links, histories, prefs.quotes])
  const provider = canvas.sources.provider
  const source = useSyncExternalStore(provider.subscribe, provider.getSnapshot)
  const captions = useMemo(() => new Map([...cards.values()].map(({turn, quote}) => {
    const raw = separateQuestion(turn.question, quote).text
    return [turn.id, source?.splitQuestion?.(raw)?.text || raw || '继续对话']
  })), [cards, source])
  function label(id: TurnId) {
    const card = cards.get(id)
    if (!card) return '来源已移除'
    const version = card.versions.length > 1 ? '版本 ' + (card.versions.indexOf(id) + 1) + ' · ' : ''
    return version + (prefs.titles?.[id] || preview(captions.get(id)!))
  }
  const markings = useSyncExternalStore(canvas.marks.subscribe, canvas.marks.getSnapshot)
  const reviews = useSyncExternalStore(canvas.reviews.state.subscribe, canvas.reviews.state.getSnapshot)
  const turns = useMemo(() => [...cards.values()].map(c => ({
    ...c.turn, question: [prefs.titles?.[c.turn.id],captions.get(c.turn.id)].filter(Boolean).join(' · '),
    answer: reviews[c.turn.id]?.revised ?? c.turn.answer,
  })), [cards, reviews, captions, prefs.titles])
  useEffect(() => {
    for (const { turn } of cards.values()) canvas.reviews.load(turn)
  }, [canvas, cards])
  useLayoutEffect(() => {
    if (body.current && restoring) return resume(body.current,restoring)
  },[restoring])
  const requested = selected && cards.get(selected)?.turn
  const locating = !!selected && !requested && history.loading
  const active = requested || (locating ? undefined : history.turns.at(-1))
  const current = active && cards.get(active.id)
  const path = useMemo(() => active ? pathTo(cards, active.id) : [], [cards, active?.id])
  const route = useMemo(() => new Set(path.map(c => c.turn.id)), [path])
  const pins = prefs.pins ?? none
  const all = useMemo(() => projectMap(cards, active?.id, prefs.folded ?? none, pathFocus, prefs.sizes),
    [cards, active?.id, prefs.folded, pathFocus, prefs.sizes])
  const drafts = useMemo(() => {
    const visible = new Set(all.map(c => c.turn.id))
    return branches.filter(d => d.root === root && visible.has(d.from))
  }, [branches, root, all])
  useLayoutEffect(() => {
    for (const draft of branches) {
      if (draft.root !== root || !draft.target) continue
      const history = histories.get(draft.target)
      const turn = history && draftReply(history.turns, draft.from, draft.target)
      if (!turn && history?.error && draft.error !== history.error) {
        canvas.updateBranch(draft.id, { error: history.error })
      }
      if (!turn) continue
      const p = store.getSnapshot()
      const inputs = draft.materials?.map(m => m.id)
      const positions = { ...p.positions }
      if (draft.parked) delete positions[draft.parked]
      store.set({ ...p, notes: draft.parked ? p.notes?.filter(n => n.id !== draft.parked) : p.notes, inputs: inputs?.length ? { ...p.inputs, [turn.id]: inputs } : p.inputs, sizes: { ...p.sizes, [turn.id]: draftSize },
        positions: draft.position ? { ...positions, [turn.id]: draft.position } : positions,
        folded: p.folded?.filter(id => id !== draft.from) })
      stack(prev => prev.map(p => p.draft === draft.id ? { ...p, draft:undefined } : p))
      canvas.closeBranch(draft.id)
      if (draft.from === active?.id && !reading) {
        focusOn(turn.session)
        choose(turn.id)
      }
    }
  }, [branches, histories, root, canvas, store, active?.id, reading])
  const rename = useCallback((id: string, text: string) => {
    const p = store.getSnapshot()
    const titles = { ...p.titles }
    if (text.trim()) titles[id] = text.trim().slice(0,80)
    else delete titles[id]
    store.set({ ...p, titles })
  },[store])
  const expand = useCallback((id: TurnId, next?: Size) => {
    const current = store.getSnapshot()
    const sizes = { ...current.sizes }
    if (next || !sizes[id]) sizes[id] = next ?? expandedSize
    else delete sizes[id]
    store.set({ ...current, sizes })
  }, [store])
  const pin = useCallback((id: TurnId) => {
    const current = store.getSnapshot()
    const ids = current.pins ?? []
    store.set({ ...current, pins: ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id] })
  }, [store])
  const fold = useCallback((id: TurnId) => {
    const current = store.getSnapshot()
    const ids = current.folded ?? []
    const hiding = !ids.includes(id) || (route.has(id) && active?.id !== id)
    store.set({ ...current, folded: hiding ? [...new Set([...ids, id])] : ids.filter(i => i !== id) })
    if (hiding && active && active.id !== id && route.has(id)) {
      editNote(undefined)
      focusOn(cards.get(id)!.turn.session)
      choose(id)
      reveal(undefined)
    }
  }, [store, active?.id, cards, route])
  const session = focus as SessionId
  useEffect(() => { onFocus(session) }, [session, onFocus])
  useEffect(() => {
    if (!active || (selected && selected !== active.id)) return
    const prefs = store.getSnapshot()
    const seq = active.startSeq
    const history = seq !== undefined && seq < (prefs.history?.[active.session] ?? Infinity)
      ? { ...prefs.history, [active.session]: seq } : prefs.history
    if (prefs.selected !== active.id || prefs.history !== history) store.set({ ...prefs, history, selected: active.id })
  }, [active, selected, store])
  useEffect(() => {
    stack(prev => prev.some(p => p.draft && !branches.some(d => d.id === p.draft))
      ? prev.filter(p => !p.draft || branches.some(d => d.id === p.draft)) : prev)
  },[branches])
  function select(id: TurnId, anchor?: Anchor, version?:Extract['version']) {
    const turn = cards.get(id)?.turn
    if (!turn) return
    restore(undefined)
    centerNode(undefined)
    versionAt(version)
    articleAt(undefined)
    editNote(undefined)
    reveal(anchor && { ...anchor })
    focusOn(turn.session)
    choose(turn.id)
    const ancestors = new Set(pathTo(cards, id).slice(0, -1).map(c => c.turn.id))
    if (prefs.folded?.some(k => ancestors.has(k)))
      store.set({ ...prefs, folded: prefs.folded.filter(k => !ancestors.has(k)) })
    read(true)
  }
  function goBack(index: number) {
    const target = trail[index]
    if (!target || !cards.has(target.turn)) return
    stack(prev => prev.slice(0,index))
    select(target.turn)
    if (target.article) { keep(target.article); articleAt(target.article) }
    if (target.view !== 'reader') read(false)
    restore(target)
  }
  const depart = useCallback((turn: string, anchor: Anchor | undefined, draft: string) => {
    const place = rememberPlace(body.current, turn, anchor, articleId, camera.current)
    restore(undefined)
    stack(prev => {
      const chain = new Set(pathTo(cards,turn).map(c => c.turn.id))
      const prior = prev.filter(p => !p.draft && p.turn !== turn && chain.has(p.turn))
      return [...prior, {...place,draft}]
    })
  }, [cards,articleId])
  const branch = useCallback((id: TurnId, quote?: Mark, draft?: Draft) => {
    const turn = cards.get(id)?.turn
    if (!turn) return
    articleAt(undefined)
    editNote(undefined)
    reveal(undefined)
    focusOn(turn.session)
    choose(id)
    read(false)
    const next = canvas.branch(root, id, quote, draft)
    if (quote || articleId || trail.length) depart(id, quote, next)
    locateDraft(next)
  }, [canvas, cards, root, depart, articleId, trail.length])
  function combine(ids = picked) {
    const materials = ids.flatMap<Material>(id => {
      const paper = prefs.notes?.find(n => n.id === id)?.paper
      if (paper) {
        const title = paper.title + ' · 第 ' + paper.page + ' 页 · ' + paper.label
        const text = [paper.label, paper.note].filter(Boolean).join('\n')
        return [{id, paper, title, full:text, marked:'', text}]
      }
      const card = cards.get(id)
      if (!card?.turn.answer || card.turn.state === 'running') return []
      const full = reviews[id]?.revised ?? card.turn.answer
      const marked = (markings[id] ?? []).filter(m => m.underline !== false).sort((a,b) => a.offset - b.offset)
        .map(m => m.text).join('\n…\n')
      return [{ id, title: label(id).slice(0, 60), full, marked, text: marked || full }]
    })
    if (!materials.length) return
    const from = materials.find(m => !m.paper)?.id ?? active?.id
    if (!from) {
      setBasket(old => [...old.filter(m => !ids.includes(m.id)), ...materials])
      pick([])
      return
    }
    const id = canvas.branch(root, from)
    canvas.updateBranch(id, {materials})
    const p = store.getSnapshot()
    const ancestors = new Set(pathTo(cards,from).map(c => c.turn.id))
    store.set({...p, folded:p.folded?.filter(k => !ancestors.has(k))})
    focusOn(ownerOf(from))
    choose(from)
    locateDraft(id)
    setPathFocus(false)
    read(false)
    pick([])
  }
  function sent(id: SessionId) {
    editNote(undefined)
    reveal(undefined)
    focusOn(id)
    choose(undefined)
    read(true)
  }
  const updateNote = useCallback((note: Note, remove?: boolean) => {
    const p = store.getSnapshot()
    const notes = (p.notes ?? []).filter(n => !remove || n.id !== note.id).map(n => n.id === note.id ? note : n)
    if (!remove) return store.set({ ...p, notes })
    editNote(id => id === note.id ? undefined : id)
    const positions = { ...p.positions }
    delete positions[note.id]
    const inputs = Object.fromEntries(Object.entries(p.inputs ?? {}).map(([key, values]) => [key, values.filter(id => id !== note.id)]))
    pick(old => old.filter(id => id !== note.id))
    setBasket(old => old.filter(m => m.id !== note.id))
    for (const d of canvas.branches.getSnapshot()) {
      if (!d.sending && d.materials?.some(m => m.id === note.id))
        canvas.updateBranch(d.id, {materials:d.materials.filter(m => m.id !== note.id)})
    }
    store.set({ ...p, positions, notes, inputs })
  }, [store, canvas, setBasket])
  function addNote() {
    const note = { id: 'note-' + crypto.randomUUID(), from: active?.id, text: '' }
    editNote(note.id)
    read(false)
    setPathFocus(false)
    store.set({ ...prefs, notes: [...(prefs.notes ?? []), note] })
  }
  function askNote(note: Note) {
    articleAt(undefined)
    if (note.paper) return combine([...new Set([...picked, note.id])])
    if (note.quote && note.from) {
      if (!cards.has(note.from)) return
      const existing = branches.find(d => d.parked === note.id)
      const id = existing?.id ?? canvas.branch(root, note.from, note.quote, { text: note.text, notes:[] })
      if (!existing) {
        canvas.updateBranch(id, { parked: note.id })
        depart(note.from, note.quote, id)
      }
      const parents = new Set(pathTo(cards,note.from).map(c => c.turn.id))
      const p = store.getSnapshot()
      if (p.folded?.some(k => parents.has(k))) store.set({ ...p, folded:p.folded.filter(k => !parents.has(k)) })
      focusOn(ownerOf(note.from))
      choose(note.from)
      editNote(undefined)
      read(false)
      setPathFocus(false)
      locateDraft(id)
      return
    }
    const from = note.from && cards.has(note.from) ? note.from : active?.id
    if (from) return branch(from, undefined, { text: note.text, notes: [] })
    editNote(undefined)
    compose({ ...note })
  }
  const composer = <Composer key={'composer:' + (active?.id ?? session)} canvas={canvas} session={session} turn={active} basket={active ? undefined : basket} setBasket={setBasket}
    leaf={!current || canFollow(current, links)} running={history.running} sent={sent} onAsk={branch} note={composing} consumed={() => compose(undefined)} />
  const article = book ? cards.get(book) : undefined
  const openBook = (id: string) => { keep(id); articleAt(id); pointAt(undefined) }
  function openOriginal() {
    if (!current) return
    const id = current.turn.id
    if (nodeJump?.turn === id && cards.has(nodeJump.article)) return openBook(nodeJump.article)
    const source = extracts.some(e=>e.targets.some(t=>t.turn===id)) || parked.some(n=>n.from===id)
    openBook(source ? id : articleFor(cards, current).turn.id)
  }
  function locate(id:string) {
    if (!article || !cards.has(id)) return
    select(id)
    read(false)
    centerNode({ turn:id, article:article.turn.id })
  }
  const start = trail[0]
  const extracts = prefs.extracts ?? emptyExtracts
  function saveExtract(item:Extract) {
    const p = store.getSnapshot()
    const history = {...p.history}
    for (const dest of [item.source,...item.targets,...item.evidence]) {
      const turn = cards.get(dest.turn)?.turn
      if (turn?.startSeq !== undefined) history[turn.session] = Math.min(history[turn.session] ?? Infinity, turn.startSeq)
    }
    store.set({...p,history,extracts:[...(p.extracts ?? []),item]})
    capture(undefined)
    stack([])
    const target = item.targets[0]!
    openBook(target.turn)
    pointAt({...target,anchor:{...target.anchor}})
  }
  function removeExtract(id:string,dest:Destination) {
    const p = store.getSnapshot()
    store.set({...p, extracts:detach(p.extracts ?? [], id,dest)})
  }
  const carry = useMemo(() => ({capture, available:(id:string) => !!cards.get(id)?.parent}),[cards])
  return <CarryContext.Provider value={carry}>
    {pickedText && <Carry reviews={reviews} host={canvas.host} picked={pickedText} cards={cards} notes={parked} marks={markings} root={start?.turn}
      captions={captions} save={saveExtract} close={()=>capture(undefined)} />}
    {start && !articleId && <nav className="ac-excursion">
      {trail.length > 1 && <Button size="sm" onClick={() => goBack(trail.length-1)}>‹ 返回上一层</Button>}
      <Button size="sm" disabled={!cards.has(start.turn)} onClick={() => goBack(0)}>
        ↖ 回到第 {cards.get(start.turn)?.turn.number} 轮{start.anchor ? '原句' : ''}
      </Button>
      <span>{start.anchor?.text || captions.get(start.turn)}</span>
      <button className="ac-origin" onClick={() => stack([])} aria-label="结束这次探索">结束</button>
    </nav>}
    <div className="ac-body" ref={body}>
    {article && <div className="ac-book" aria-hidden={!articleId} inert={!articleId}>
      <Original extracts={extracts} jump={articleJump} detach={removeExtract} changeArticle={openBook} article={article} canvas={canvas} captions={captions} cards={cards} notes={parked}
      revised={reviews} ask={branch} askNote={askNote} back={() => articleAt(undefined)} readNode={select} locate={locate} /></div>}
    <div className="ac-map" inert={!!articleId}>
      {(all.length > 0 || !!prefs.notes?.length) && <CanvasMap jump={nodeJump} camera={camera} restore={restoring} captions={captions} canvas={canvas} titles={prefs.titles} rename={rename} inputs={prefs.inputs} picked={picked} toggle={toggle} notes={pathFocus ? emptyNotes : prefs.notes?.filter(n => !drafts.some(d => d.parked === n.id)) ?? emptyNotes}
        drafts={drafts} branch={branch} newDraft={newDraft} focused={focused}
        editing={editing} ask={askNote} update={updateNote} expand={expand} cards={all} active={active?.id} select={select} positions={prefs.positions}
        pins={pins} pin={pin} fold={fold} markings={markings} reviewed={reviews}
        focus={pathFocus} toggleFocus={() => setPathFocus(!pathFocus)}
        tidy={() => { store.set({ ...prefs, positions: {} }); setPathFocus(false) }}
        moved={(id, point) => store.set({ ...prefs, positions: { ...prefs.positions, [id]: point } })} />}
      <div className="ac-tools">
        {!history.loading && <div className="ac-context">
          {current && !reading && <Button size="sm" onClick={openOriginal}>按原文阅读</Button>}
          <Button size="sm" title={active ? 'Ctrl 点击材料或回答，沿首个回答继续' : '选择画布上的全部论文材料'} aria-pressed={!!active && picked.includes(active.id)}
            disabled={(!active?.answer || active.state === 'running') && !prefs.notes?.some(n => n.paper)} onClick={() => {
              if (active?.answer && active.state !== 'running') toggle(active.id)
              else pick(prefs.notes?.filter(n => n.paper).map(n => n.id) ?? [])
            }}>
            {picked.length ? '已选 ' + picked.length : '多选'}
          </Button>
          {!!picked.length && <>
            <Button size="sm" variant="primary" disabled={picked.length < 2 && !picked.some(id => id.startsWith('paper-'))} onClick={() => combine()}>合并提问</Button>
            <Button size="sm" onClick={() => pick([])}>取消</Button>
          </>}
          <Tooltip portal side="bottom" label="在这里记便签">
            <Button size="sm" aria-label="新建便签" onClick={addNote}><IconListPenOutlineRegular /></Button>
          </Tooltip>
          {!start && path.length > 1 && <Button size="sm" title={label(path[0]!.turn.id)} onClick={() => select(path[0]!.turn.id)}>
            <IconBranchOutlineRegular />整图起点
          </Button>}
          {!!parked.length && <Menu portal open={laterOpen} onClose={() => later(false)}
            anchor={<Button size="sm" onClick={() => later(!laterOpen)}>待问 {parked.length}</Button>}
            items={parked.map(n => ({ id:n.id, label:preview(n.text || n.quote!.text).slice(0,48),disabled:!n.from || !cards.has(n.from) }))}
            onSelect={id => { later(false); const n = parked.find(n => n.id === id); if (n) askNote(n) }} />}
          {!!pins.length && <Menu portal open={pinsOpen} onClose={() => openPins(false)}
            anchor={<Button size="sm" aria-label="固定节点列表" onClick={() => openPins(!pinsOpen)}>
              <IconPinOutlineRegular />{pins.length}
            </Button>}
            items={pins.map(id => ({ id, label: cards.has(id) ? label(id).slice(0, 40) : '载入中…',
              disabled: !cards.has(id) }))}
            onSelect={id => { select(id); openPins(false) }} />}
        </div>}
        {active && <Search turns={turns} active={active} select={select} />}
        {history.older && <Button size="sm" variant="outline" disabled={history.loading} onClick={() => void older(focus)}>加载更早对话</Button>}
      </div>
      {!active && !history.error && <div className="ac-empty" data-notes={!!prefs.notes?.length || undefined}>
        <IconHubOutlineRegular size={32} />
        {history.loading ? '读取会话…' : '在这个会话里提出第一个问题'}
        {!history.loading && composer}
      </div>}
      {selected && selected === request?.turn && !requested && !history.loading && !history.error &&
        <div className="ac-error" role="alert">这轮对话尚未载入</div>}
      {history.error && <div className="ac-error" role="alert">{history.error}</div>}
    </div>
    {active && current && reading && <Reader version={showVersion} original={openOriginal} turn={active} canvas={canvas} jump={jump} quote={current.quote} onAsk={branch}
      tools={<>{prefs.inputs?.[active.id]?.map((id, i) => !id.startsWith('paper-') && <Button size="sm" key={id} disabled={!cards.has(id)}
        onClick={() => select(id)}>↖ 材料 {i+1} · {label(id).slice(0,22)}</Button>)}
        <Versions canvas={canvas} card={current} select={select} sent={sent} /></>}
      attempted={canvas.submitted.get(session)?.after === active.number - 1 ? canvas.submitted.get(session)?.text : undefined} previous={path.at(-2)?.turn}
      next={cards.get(current.children[0] ?? '')?.turn} select={select} close={() => read(false)}>
      {current.children.length > 1 && <Branches key={'paths:' + active.id} label={label} ids={current.children} select={select} />}
      {composer}
    </Reader>}
    </div>
  </CarryContext.Provider>
}

export function CanvasPanel({ canvas }: { canvas: Canvas }) {
  const { host, storage } = canvas
  const status = useSyncExternalStore(storage.status.subscribe, storage.status.getSnapshot)
  const list = useSyncExternalStore(host.sessions.list.subscribe, host.sessions.list.getSnapshot)
  const links = useSyncExternalStore(canvas.links.subscribe, canvas.links.getSnapshot)
  const [request, open] = useState<OpenRequest | undefined>(() => {
    const session = currentSession(list)?.id
    return canvas.requested.getSnapshot() ?? (session ? { session } : undefined)
  })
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
    if (!starting || !list.byId[starting]) {
      const session = currentSession(list)?.id
      pin(session ?? list.ids[0])
      if (session && !request) open({ session })
    }
  }, [list, starting, request])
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
      {root && <SessionMenu hasMaterials={canvas.storage.hasMaterials} host={host} links={links} list={list} current={root}
        select={id => { report(''); pin(id); open(undefined) }} />}
      <Tooltip label="新建画布" portal side="bottom">
        <Button size="sm" aria-label="新建画布" disabled={busy} onClick={() => void create()}><IconPlusOutlineRegular /></Button>
      </Tooltip>
      {status.ready && <ReviewSwitch canvas={canvas} />}
    </header>
    {status.error && <div className="ac-save-status" role="alert">
      {status.error}
      {!status.conflict && <Button size="sm" onClick={storage.retry}>重试</Button>}
    </div>}
    {error && <div role="alert">{error}</div>}
    {!status.ready ? (!status.error && <div className="ac-save-status">读取画布…</div>) : root ? <Board canvas={canvas} key={root + ':' + (request?.material ?? request?.draft ?? request?.turn ?? request?.session ?? '') + ':' + (request?.locateFrom ?? '')} root={root} request={request} onFocus={setFocus} links={lanes} running={running} /> :
      <div className="ac-empty"><IconHubOutlineRegular size={32} />
        <Button variant="primary" disabled={busy} onClick={() => void create()}>新建对话</Button>
      </div>}
  </section>
}
