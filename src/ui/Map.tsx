import { useState, createContext, memo, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  Background, Handle, NodeResizeControl, Position, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow,
  useStore, type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import {
  Button, IconFullscreenOutlineRegular, IconGoalOutlineRegular, IconPlusOutlineRegular, Tooltip,
  IconBranchOutlineRegular, IconPinOutlineRegular, IconWorkspaceTreeOutlineRegular, IconLayersOutlineRegular,
  IconChevronUpOutlineRegular, IconEyeOutlineRegular, IconRightUpOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Source } from './Source.tsx'
import { NoteContext, Sticky, type NoteNode } from './Notes.tsx'
import { canFollow, draftSize, noteSize, placeNotes, type Size, type VisibleCard, type Point } from '../core/graph.ts'
import { BranchEditor, type BranchNode } from './Branch.tsx'
import { Answer, selectedPassage, type AskBranch } from './Answer.tsx'
import { ActivityLog, Interaction } from './ActivityLog.tsx'
import type { BranchDraft, Canvas, Note } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'
import type { Mark } from '../core/quote.ts'
import { preview, type Turn, type TurnId } from '../core/turn.ts'

type NodeData = {
  turn: Turn
  short?: string
  excerpt?: string
  rank: number
  question: string
  version: string
  expanded: boolean
  hidden: number
  children: number
  pinned: boolean
  marked: number
  reviewed?: string
  branch: boolean
}
type TurnNode = Node<NodeData, 'turn'>
type MapNode = TurnNode | NoteNode | BranchNode
const Actions = createContext<Pick<MapProps, 'rename' | 'fold' | 'pin' | 'canvas' | 'expand' | 'select' | 'branch'> | null>(null)
type MapProps = {
  jump?: { turn:string }
  camera: { current?: import('@xyflow/react').Viewport }
  restore?: import('./return.ts').Place
  captions: Map<string, string>
  titles?: Record<string,string>
  rename: (id: string, text: string) => void
  inputs?: Record<string,string[]>
  picked: string[]
  toggle: (id: string) => void
  cards: VisibleCard[]
  drafts: BranchDraft[]
  branch: AskBranch
  newDraft?: string
  focused: () => void
  notes: Note[]
  editing?: string
  update: (note: Note, remove?: boolean) => void
  ask: (note: Note) => void
  canvas: Canvas
  expand: (id: TurnId, size?: Size) => void
  fold: (id: TurnId) => void
  pin: (id: TurnId) => void
  pins: TurnId[]
  markings: Record<TurnId, Mark[]>
  reviewed: Record<TurnId, { revised?: string }>
  tidy: () => void
  focus: boolean
  toggleFocus: () => void
  active?: TurnId
  select: (id: TurnId, anchor?: Mark) => void
  positions: Record<TurnId, Point>
  moved: (id: TurnId, point: Point) => void
}

const states = { running: '生成中', stopped: '已停止', error: '生成失败', done: '' }

const TurnCard = memo(function TurnCard({ data, selected }: NodeProps<TurnNode>) {
  const { turn, question, version, hidden, pinned, marked, reviewed, branch } = data
  const actions = useContext(Actions)!
  const density = useStore(s => s.transform[2] < .56 ? 'far' : s.transform[2] < .9 ? 'mid' : 'near')
  const small = density === 'far'
  const [title, set] = useState<string>()
  const label = data.short || preview(question) || '继续对话'
  const full = data.expanded
  return <div className="ac-card" data-density={density} data-rank={data.rank || undefined} data-active={selected || undefined} data-compact={(small && !full) || undefined} data-expanded={full || undefined}>
    <Handle type="target" position={Position.Left} />
    <div className="ac-meta">
      <span>{branch && !version ? '分支 · ' : ''}第 {turn.number} 轮{version}</span>
      <Source canvas={actions.canvas} turn={turn} compact />
      <span data-state={turn.state}>{states[turn.state] || (reviewed ? '已复核修订' : marked ? marked + ' 处划线' : turn.model)}</span>
    </div>
    {title === undefined ? <strong title={question}>{label}</strong> :
      <input autoFocus maxLength={80} value={title} placeholder="留空恢复原提问" aria-label="节点短标题"
        className="ac-title-input nodrag nopan" onClick={e => e.stopPropagation()} onChange={e => set(e.target.value)}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') set(undefined)
        }} onBlur={() => { actions.rename(turn.id,title); set(undefined) }} />}
    <button type="button" className="ac-rename ac-pin-node nodrag nopan" title="修改短标题" aria-label="修改短标题"
      onClick={e => { e.stopPropagation(); set(data.short ?? '') }}>✎</button>
    {full ? <>
      <div className="ac-document ac-inline nodrag nopan nowheel" onClick={e => e.stopPropagation()}>
        <ActivityLog steps={turn.activity} />
        {turn.answer && <Answer canvas={actions.canvas} turn={reviewed ? { ...turn, answer: reviewed } : turn}
          onAsk={actions.branch} />}
        {turn.state === 'running' && <Interaction host={actions.canvas.host} id={turn.session as SessionId} />}
        {turn.error && <div role="alert">{turn.error}</div>}
      </div>
      <div className="ac-card-actions nodrag nopan" onClick={e => e.stopPropagation()}>
        {turn.endSeq !== undefined && <Button size="sm" onMouseDown={e => e.preventDefault()}
          onClick={e => actions.branch(turn.id, selectedPassage(e.currentTarget.closest('.ac-card'), actions.canvas, turn.id))}>
          <IconBranchOutlineRegular />分支提问
        </Button>}
        <Button size="sm" onClick={() => actions.select(turn.id)}>
          阅读 <IconRightUpOutlineRegular />
        </Button>
      </div>
      <NodeResizeControl position="bottom-right" minWidth={320} minHeight={270} maxWidth={980} maxHeight={1100}
        onResizeEnd={(_, size) => actions.expand(turn.id, { width: size.width, height: size.height })}
        className="ac-resize" />
    </> : !small && <p>{density === 'mid' && data.excerpt ? '“' + preview(data.excerpt) + '”'
      : preview(reviewed || turn.answer || turn.error || states[turn.state])}</p>}
    <button type="button" className="ac-expand-node nodrag nopan" aria-label={data.expanded ? '收起卡片' : '原地展开'}
      title={data.expanded ? '收起卡片' : '原地展开'} aria-pressed={data.expanded}
      onClick={e => { e.stopPropagation(); actions.expand(turn.id) }}>
      {data.expanded ? <IconChevronUpOutlineRegular size={14} /> : <IconEyeOutlineRegular size={14} />}
    </button>
    <button type="button" className="ac-pin-node nodrag nopan" aria-label={pinned ? '取消固定' : '固定节点'}
      title={pinned ? '取消固定' : '固定节点'} aria-pressed={pinned}
      onClick={e => { e.stopPropagation(); actions.pin(turn.id) }}><IconPinOutlineRegular size={14} /></button>
    {data.children > 0 && <button type="button" className="ac-fold nodrag nopan"
      aria-label={hidden ? '展开 ' + hidden + ' 个节点' : '折叠后续节点'}
      title={hidden ? '展开后续节点' : '折叠后续节点'} aria-expanded={!hidden}
      onClick={e => { e.stopPropagation(); actions.fold(turn.id) }}>{hidden ? '+' + hidden : '−'}</button>}
    <Handle type="source" position={Position.Right} />
  </div>
})

const nodeTypes = { turn: TurnCard, note: Sticky, branch: BranchEditor }
const options = { hideAttribution: true }
const accessibility = {
  'node.a11yDescription.default': '按回车阅读当前节点。',
  'node.a11yDescription.keyboardDisabled': '按回车阅读当前节点。',
}
const duration = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240

function revealAxis(start: number, size: number, min: number, max: number) {
  // When a card is larger than the viewport, show the start of its content.
  if (start < min || size > max - min) return min - start
  return Math.min(0, max - start - size)
}

function View({ camera, restore, jump, captions, titles, inputs, picked, toggle, cards, notes, editing, active, select, positions, moved, pins, markings, reviewed, focus, toggleFocus, tidy,
  canvas, drafts, newDraft, focused }: MapProps) {
  const flow = useReactFlow<MapNode>()
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>([])
  const width = useStore(s => s.width)
  const height = useStore(s => s.height)
  const ready = useStore(s => !!s.panZoom)
  const centered = useRef<typeof jump>(undefined)
  const restored = useRef<typeof restore>(undefined)
  const viewport = useRef<{ width: number; height: number; active?: string; focus: boolean; count: number; manual: boolean; editor?: string; expanded?: string }>(undefined)
  const edges = useMemo<Edge[]>(() => {
    const ids = new Set([...cards.map(c => c.turn.id), ...notes.filter(n=>n.paper).map(n=>n.id)])
    const additional = (target: string, parent: string | undefined, sources?: string[]): Edge[] =>
      (sources ?? []).filter(id => id !== parent && ids.has(id)).map(source => ({
        source, target, id:source + '>' + target, ariaLabel:'汇合材料', className:'ac-merge-line', style:{strokeDasharray:'2 5'}
      }))
    return [...cards.flatMap(c => additional(c.turn.id,c.parent,inputs?.[c.turn.id])),
      ...drafts.flatMap(d => additional(d.id,d.from,d.materials?.map(m => m.id))),
      ...cards.flatMap(card => card.parent ? [{
    id: card.turn.id, style: card.branch ? { strokeDasharray: '6 5' } : undefined, source: card.parent, target: card.turn.id,
    ariaLabel: '连接到第 ' + card.turn.number + ' 轮',
    className: card.onPath ? 'ac-line-active' : '',
  }] : []).concat(notes.flatMap(n => n.from && ids.has(n.from)
    ? [{ id: n.id, source: n.from, target: n.id, className: 'ac-note-line', style: { strokeDasharray: '3 5' }, ariaLabel: '便签来源' }]
    : [])).concat(drafts.map(d => ({ id: d.id, source: d.from, target: d.id, className: 'ac-line-active',
      style: { strokeDasharray: '6 5' }, ariaLabel: '分支提问来源' })))]
  }, [cards, notes, drafts, inputs])
  useEffect(() => {
    setNodes(previous => {
      const byId = new Map(previous.map(node => [node.id, node]))
      const result: MapNode[] = cards.map<TurnNode>(({ turn, position, versions, hiddenCount, children, branch, size, expanded }) => {
        const version = versions.length > 1 ? ' · 版本 ' + (versions.indexOf(turn.id) + 1) : ''
        const question = captions.get(turn.id) ?? turn.question
        const item = byId.get(turn.id)
        const prev = item?.type === 'turn' ? item : undefined
        const point = focus ? position : positions[turn.id] ?? position
        const selected = active === turn.id
        const data: NodeData = { short:titles?.[turn.id], excerpt:markings[turn.id]?.find(m => m.underline !== false)?.text, rank:picked.indexOf(turn.id)+1, turn, expanded, question, version, hidden: hiddenCount, branch, children: children.length,
          pinned: pins.includes(turn.id), marked: markings[turn.id]?.filter(m => m.underline !== false).length ?? 0, reviewed: reviewed[turn.id]?.revised }
        if (prev?.resizing) return prev
        if (prev && prev.width === size.width && prev.height === size.height && prev.selected === selected && (Object.keys(data) as (keyof NodeData)[]).every(k => prev.data[k] === data[k]) &&
          (prev.dragging || (prev.position.x === point.x && prev.position.y === point.y))) return prev
        return {
          ...prev, id: turn.id, selected, data, type: 'turn',
          position: prev?.dragging ? prev.position : point,
          ...size, ariaLabel: question || '继续对话',
        }
      })
      const paperNotes = notes.filter(n => n.paper)
      const points = placeNotes(result, notes.filter(n => !n.paper), positions)
      const obstacles = [...result, ...[...points].map(([id,position]) => ({id,position,...noteSize}))]
      for (const n of paperNotes) {
        if (positions[n.id]) {
          points.set(n.id, positions[n.id]!)
          obstacles.push({id:n.id, position:positions[n.id]!, ...noteSize})
        }
      }
      obstacles.sort((a,b) => a.position.y - b.position.y)
      let y = 0
      for (const n of paperNotes) {
        if (points.has(n.id)) continue
        const x = -noteSize.width - 70
        for (const item of obstacles) {
          if (item.position.x < x + noteSize.width + 18 && item.position.x + (item.width ?? noteSize.width) > x - 18 &&
            item.position.y < y + noteSize.height + 20) y = Math.max(y, item.position.y + (item.height ?? noteSize.height) + 22)
        }
        points.set(n.id, {x, y})
        y += noteSize.height + 22
      }
      for (const note of notes) {
        const prev = byId.get(note.id)
        const point = points.get(note.id)!
        const rank = picked.indexOf(note.id)+1
        const edit = note.id === editing
        if (prev?.type === 'note' && prev.data.note === note && prev.data.editing === edit && prev.data.rank === rank &&
          (prev.dragging || (prev.position.x === point.x && prev.position.y === point.y))) {
          result.push(prev)
        } else {
          result.push({ ...prev, type: 'note', ...noteSize, id: note.id, data: { note, editing: edit, rank },
            ariaLabel: note.paper ? note.paper.label + ' · ' + note.paper.title : '画布便签', position: prev?.dragging ? prev.position : point })
        }
      }
      if (drafts.length) {
        const placed = placeNotes(result, drafts, Object.fromEntries(drafts.flatMap(d => d.position ? [[d.id, d.position]] : [])), draftSize)
        for (const draft of drafts) {
          const card = cards.find(c => c.turn.id === draft.from)!
          const source = card.turn
          const follow = draft.target ? draft.target === source.session : canFollow(card, canvas.links.getSnapshot())
          const prev = byId.get(draft.id)
          const position = prev?.dragging ? prev.position : placed.get(draft.id)!
          const focusInput = newDraft === draft.id
          if (prev?.type === 'branch' && prev.data.draft === draft && prev.data.source === source && prev.data.follow === follow &&
            prev.data.focusInput === focusInput && prev.position.x === position.x && prev.position.y === position.y) {
            result.push(prev)
          } else {
            result.push({ ...prev, ...draftSize, id: draft.id, type: 'branch', position, ariaLabel: follow ? '追问' : '分支提问',
              data: { canvas, draft, source, follow, focusInput, focused } })
          }
        }
      }
      return previous.length === result.length && result.every((item, i) => item === previous[i]) ? previous : result
    })
  }, [setNodes, captions, titles, cards, picked, active, positions, pins, markings, reviewed, focus, notes, editing, drafts, canvas, newDraft, focused])
  const center = useCallback((animated: boolean) => {
    const node = active ? flow.getNode(active) : undefined
    if (!node) return
    void flow.setCenter(node.position.x + node.width! / 2, node.position.y + node.height! / 2,
      { zoom: animated ? Math.max(.78, flow.getZoom()) : 1, duration: animated ? duration() : 0 })
  }, [active, flow])
  useEffect(() => {
    if (!width || !height || !ready || !nodes.length) return
    const last = viewport.current
    const expanded = nodes.filter(n => n.type === 'turn' && n.data.expanded).map(n => n.id).join(',')
    const editor = nodes.findLast((n): n is BranchNode => n.type === 'branch' && n.data.focusInput)
    if (editor && last?.editor !== editor.id) {
      viewport.current = { width, height, active, focus, count: nodes.length, manual: !!Object.keys(positions).length, editor: editor.id, expanded }
      const source = nodes.find(n => n.id === editor.data.draft.from)
      const scale = Math.max(.18, Math.min(1, (width - 48) / draftSize.width, (height - 136) / draftSize.height))
      const left = source ? Math.max(source.position.x, editor.position.x + draftSize.width - (width - 48) / scale) : editor.position.x
      void flow.setCenter((left + editor.position.x + draftSize.width) / 2, editor.position.y + draftSize.height / 2,
        { zoom: scale, duration: last ? duration() : 0 })
      return
    }
    if (jump && jump !== centered.current && jump.turn === active) {
      const target = nodes.find(n => n.id === active && n.selected)
      if (!target) return
      centered.current = jump
      viewport.current = { width, height, active, focus, count:nodes.length, manual:!!Object.keys(positions).length, expanded }
      const zoom = Math.max(.18, Math.min(Math.max(.88,flow.getZoom()), (width-56)/target.width!, (height-148)/target.height!))
      void flow.setCenter(target.position.x + target.width!/2, target.position.y + target.height!/2,
        { zoom, duration:duration() })
      return
    }
    if (restore?.camera && restore !== restored.current && active === restore.turn && nodes.some(n => n.id === active)) {
      restored.current = restore
      viewport.current = { width, height, active, focus, count:nodes.length, manual:!!Object.keys(positions).length, expanded }
      void flow.setViewport(restore.camera)
      return
    }
    if (last && last.width === width && last.height === height && last.active === active &&
        last.focus === focus && last.count === nodes.length && last.expanded === expanded && last.manual === !!Object.keys(positions).length) return
    if (active && !nodes.some(n => n.id === active)) return
    const frame = requestAnimationFrame(() => {
      const manual = !!Object.keys(positions).length
      viewport.current = { width, height, active, focus, count: nodes.length, manual, expanded }
      const note = editing && flow.getNode(editing)
      if (note && last?.count !== nodes.length && !(note.type === 'note' && note.data.note.paper && nodes.length < 4)) {
        void flow.setCenter(note.position.x + noteSize.width / 2, note.position.y + noteSize.height / 2 + (active ? 0 : 74), { zoom: 1, duration: duration() })
        return
      }
      const reflow = !last || width !== last.width || height !== last.height || focus !== last.focus ||
        (last.manual && !manual) || last.count !== nodes.length
      if (reflow) {
        const all = flow.getNodesBounds(nodes)
        const reserve = active ? 0 : 205
        const fit = Math.min(1, (width - 64) / all.width, (height - 140 - reserve) / all.height)
        if (fit > .58 || (!active && fit > .18)) {
          void flow.setCenter(all.x + all.width / 2, all.y + all.height / 2 + reserve / (fit * 2), { zoom: fit })
          return
        }
      }
      const node = active ? flow.getNode(active) : undefined
      if (!node || !last) return center(false)
      // Keep the user's scale and the nearby branches in place when following an anchor.
      const { x, y, zoom } = flow.getViewport()
      const left = node.position.x * zoom + x
      const top = node.position.y * zoom + y
      const dx = revealAxis(left, node.width! * zoom, 20, width - 20)
      const dy = revealAxis(top, node.height! * zoom, 64, height - 68)
      if (dx || dy) void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: duration() })
    })
    return () => cancelAnimationFrame(frame)
  }, [restore, jump, flow, ready, width, height, nodes, active, center, focus, positions, editing])
  return <ReactFlow<MapNode>
    onMove={(_, position) => { camera.current = position }}
    nodeTypes={nodeTypes} nodes={nodes} edges={edges} onNodesChange={onNodesChange}
    onNodeClick={(e, n) => {
      if (n.type !== 'turn') return
      if (e.ctrlKey || e.metaKey || picked.length) {
        if (n.data.turn.answer && n.data.turn.state !== 'running') toggle(n.id)
      } else select(n.id)
    }}
    nodesDraggable={!focus} onNodeDragStop={(_, n) => n.type === 'branch'
      ? canvas.updateBranch(n.id, { position: n.position }) : moved(n.id, n.position)}
    nodesFocusable elementsSelectable={false} edgesReconnectable={false} selectionOnDrag={false}
    onKeyDown={e => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('.react-flow__node')?.dataset.id
      if (id && !(e.target as HTMLElement).closest('button,textarea') && e.key === 'Enter') select(id)
    }}
    nodesConnectable={false} edgesFocusable={false} deleteKeyCode={null}
    minZoom={.18} maxZoom={1.6} onlyRenderVisibleElements
    proOptions={options} ariaLabelConfig={accessibility} panOnScroll zoomOnDoubleClick={false}
  >
    <Background gap={22} size={1} color="var(--ac-grid)" />
    <div className="ac-map-controls nodrag nopan">
      <Tooltip label={focus ? '退出路径聚焦' : '聚焦当前路径'} portal side="top">
        <Button size="sm" aria-label="聚焦当前路径" aria-pressed={focus} onClick={toggleFocus}><IconLayersOutlineRegular /></Button>
      </Tooltip>
      <Tooltip label="整理地图" portal side="top">
        <Button size="sm" aria-label="整理地图" onClick={tidy}><IconWorkspaceTreeOutlineRegular /></Button>
      </Tooltip>
      <i />
      <Tooltip label="缩小" portal side="top">
        <Button size="sm" aria-label="缩小" onClick={() => void flow.zoomOut({ duration: duration() })}>−</Button>
      </Tooltip>
      <button type="button" className="ac-zoom" title="还原缩放" onClick={() => void flow.zoomTo(1, { duration: duration() })}><Zoom /></button>
      <Tooltip label="放大" portal side="top">
        <Button size="sm" aria-label="放大" onClick={() => void flow.zoomIn({ duration: duration() })}><IconPlusOutlineRegular /></Button>
      </Tooltip>
      <i />
      <Tooltip label="查看全图" portal side="top">
        <Button size="sm" aria-label="查看全图" onClick={() => void flow.fitView({ padding: .16, maxZoom: 1, duration: duration() })}><IconFullscreenOutlineRegular /></Button>
      </Tooltip>
      <Tooltip label="定位当前节点" portal side="top">
        <Button size="sm" aria-label="定位当前节点" onClick={() => center(true)}><IconGoalOutlineRegular /></Button>
      </Tooltip>
    </div>
  </ReactFlow>
}

function Zoom() {
  return <>{useStore(s => Math.round(s.transform[2] * 100))}%</>
}

// Keep event handlers current without invalidating every visible card on each token.
export function CanvasMap(props: MapProps) {
  const { canvas, expand, pin, update, rename } = props
  const handlers = useRef(props)
  useLayoutEffect(() => { handlers.current = props }, [props])
  const select = useCallback((id: TurnId, anchor?: Mark) => handlers.current.select(id, anchor), [])
  const fold = useCallback((id: TurnId) => handlers.current.fold(id), [])
  const ask = useCallback((note: Note) => handlers.current.ask(note), [])
  const branch = useCallback<AskBranch>((...args) => handlers.current.branch(...args), [])
  const actions = useMemo(() => ({ canvas, expand, fold, pin, select, branch, rename }), [canvas, expand, fold, pin, select, branch, rename])
  const tools = useMemo(() => ({ canvas, toggle: props.toggle, update, ask, select }), [canvas, props.toggle, update, ask, select])
  return <Actions.Provider value={actions}><NoteContext.Provider value={tools}>
    <ReactFlowProvider><View {...props} /></ReactFlowProvider>
  </NoteContext.Provider></Actions.Provider>
}
