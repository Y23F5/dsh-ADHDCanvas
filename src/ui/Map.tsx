import { createContext, memo, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  Background, Handle, NodeResizeControl, Position, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow,
  useStore, type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import {
  Button, IconFullscreenOutlineRegular, IconGoalOutlineRegular, IconPlusOutlineRegular, Tooltip,
  IconPinOutlineRegular, IconWorkspaceTreeOutlineRegular, IconLayersOutlineRegular,
  IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconEyeOutlineRegular, IconRightUpOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { NoteContext, Sticky, type NoteNode } from './Notes.tsx'
import { noteSize, placeNotes, type Size, type VisibleCard, type Point } from '../core/graph.ts'
import { Answer } from './Answer.tsx'
import { ActivityLog } from './ActivityLog.tsx'
import type { Canvas, Note } from '../dsh/board.ts'
import { separateQuestion } from '../core/quote.ts'
import { preview, type Turn, type TurnId } from '../core/turn.ts'

type NodeData = {
  turn: Turn
  question: string
  version: string
  expanded: boolean
  showPreview: boolean
  hidden: number
  children: number
  pinned: boolean
  marked: number
  reviewed?: string
  branch: boolean
}
type TurnNode = Node<NodeData, 'turn'>
type MapNode = TurnNode | NoteNode
const Actions = createContext<Pick<MapProps, 'fold' | 'pin' | 'canvas' | 'expand' | 'select'> | null>(null)
type MapProps = {
  cards: VisibleCard[]
  notes: Note[]
  editing?: string
  update: (note: Note, remove?: boolean) => void
  ask: (note: Note) => void
  canvas: Canvas
  expand: (id: TurnId, size?: Size) => void
  fold: (id: TurnId) => void
  pin: (id: TurnId) => void
  pins: TurnId[]
  markings: Record<TurnId, unknown[]>
  reviewed: Record<TurnId, { revised?: string }>
  tidy: () => void
  focus: boolean
  toggleFocus: () => void
  active?: TurnId
  select: (id: TurnId) => void
  positions: Record<TurnId, Point>
  moved: (id: TurnId, point: Point) => void
}

const states = { running: '生成中', stopped: '已停止', error: '生成失败', done: '' }

const TurnCard = memo(function TurnCard({ data, selected }: NodeProps<TurnNode>) {
  const { turn, question, version, hidden, pinned, marked, reviewed, branch } = data
  const actions = useContext(Actions)!
  const full = data.expanded
  const excerpt = !full && data.showPreview && preview(reviewed || turn.answer || turn.error || states[turn.state])
  return <div className="ac-card" data-active={selected || undefined} data-expanded={full || undefined}>
    <Handle type="target" position={Position.Left} />
    <div className="ac-meta">
      <span>{branch && !version ? '分支 · ' : ''}第 {turn.number} 轮{version}</span>
      <span data-state={turn.state}>{states[turn.state] || (reviewed ? '已复核修订' : marked ? marked + ' 处划线' : turn.model)}</span>
    </div>
    <strong>{preview(question) || '继续对话'}</strong>
    {full ? <>
      <div className="ac-document ac-inline nodrag nopan nowheel" onClick={e => e.stopPropagation()}>
        <ActivityLog steps={turn.activity} />
        {turn.answer && <Answer canvas={actions.canvas} turn={reviewed ? { ...turn, answer: reviewed } : turn}
          onAsk={() => actions.select(turn.id)} />}
        {turn.error && <div role="alert">{turn.error}</div>}
      </div>
      <Button className="nodrag ac-continue" size="sm" onClick={e => { e.stopPropagation(); actions.select(turn.id) }}>
        阅读与追问 <IconRightUpOutlineRegular />
      </Button>
      <NodeResizeControl position="bottom-right" minWidth={320} minHeight={270} maxWidth={980} maxHeight={1100}
        onResizeEnd={(_, size) => actions.expand(turn.id, { width: size.width, height: size.height })}
        className="ac-resize" />
    </> : excerpt && <button type="button" className="ac-excerpt nodrag nopan" title="展开完整回答"
      aria-label={'展开完整回答 · ' + excerpt} aria-expanded={false}
      onClick={e => { e.stopPropagation(); actions.expand(turn.id) }}>
      <span>{excerpt}</span><IconChevronDownOutlineRegular size={14} />
    </button>}
    <button type="button" className="ac-expand-node nodrag nopan" aria-label={full ? '收起卡片' : '原地展开'}
      title={full ? '收起卡片' : '原地展开'} aria-expanded={full}
      onClick={e => { e.stopPropagation(); actions.expand(turn.id) }}>
      {full ? <IconChevronUpOutlineRegular size={14} /> : <IconEyeOutlineRegular size={14} />}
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

const nodeTypes = { turn: TurnCard, note: Sticky }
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

function View({ cards, notes, editing, active, select, positions, moved, pins, markings, reviewed, focus, toggleFocus, tidy }: MapProps) {
  const flow = useReactFlow<MapNode>()
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>([])
  const width = useStore(s => s.width)
  const height = useStore(s => s.height)
  const ready = useStore(s => !!s.panZoom)
  const previousNodes = useRef(nodes)
  const viewport = useRef<{ width: number; height: number; active?: string; focus: boolean; count: number; manual: boolean }>(undefined)
  const edges = useMemo<Edge[]>(() => cards.flatMap(card => card.parent ? [{
    id: card.turn.id, style: card.branch ? { strokeDasharray: '6 5' } : undefined, source: card.parent, target: card.turn.id,
    ariaLabel: '连接到第 ' + card.turn.number + ' 轮',
    className: card.onPath ? 'ac-line-active' : '',
  }] : []).concat(notes.flatMap(n => n.from && cards.some(c => c.turn.id === n.from)
    ? [{ id: n.id, source: n.from, target: n.id, className: 'ac-note-line', style: { strokeDasharray: '3 5' }, ariaLabel: '便签来源' }]
    : [])), [cards, notes])
  useEffect(() => {
    setNodes(previous => {
      const byId = new Map(previous.map(node => [node.id, node]))
      const result: MapNode[] = cards.map<TurnNode>(({ turn, position, quote, versions, hiddenCount, children, branch, size, expanded, showPreview }) => {
        const version = versions.length > 1 ? ' · 版本 ' + (versions.indexOf(turn.id) + 1) : ''
        const question = separateQuestion(turn.question, quote).text
        const item = byId.get(turn.id)
        const prev = item?.type === 'turn' ? item : undefined
        const point = focus ? position : positions[turn.id] ?? position
        const selected = active === turn.id
        const data: NodeData = { turn, expanded, showPreview, question, version, hidden: hiddenCount, branch, children: children.length,
          pinned: pins.includes(turn.id), marked: markings[turn.id]?.length ?? 0, reviewed: reviewed[turn.id]?.revised }
        if (prev?.resizing) return prev
        if (prev && prev.width === size.width && prev.height === size.height && prev.selected === selected && (Object.keys(data) as (keyof NodeData)[]).every(k => prev.data[k] === data[k]) &&
          (prev.dragging || (prev.position.x === point.x && prev.position.y === point.y))) return prev
        return {
          ...prev, id: turn.id, selected, data, type: 'turn',
          position: prev?.dragging ? prev.position : point,
          ...size, ariaLabel: question || '继续对话',
        }
      })
      const points = notes.length ? placeNotes(result, notes, positions) : undefined
      for (const note of notes) {
        const prev = byId.get(note.id)
        const point = points!.get(note.id)!
        const edit = note.id === editing
        if (prev?.type === 'note' && prev.data.note === note && prev.data.editing === edit &&
          (prev.dragging || (prev.position.x === point.x && prev.position.y === point.y))) {
          result.push(prev)
        } else {
          result.push({ ...prev, type: 'note', ...noteSize, id: note.id, data: { note, editing: edit },
            ariaLabel: '画布便签', position: prev?.dragging ? prev.position : point })
        }
      }
      return previous.length === result.length && result.every((item, i) => item === previous[i]) ? previous : result
    })
  }, [setNodes, cards, active, positions, pins, markings, reviewed, focus, notes, editing])
  const center = useCallback((animated: boolean) => {
    const node = active ? flow.getNode(active) : undefined
    if (!node) return
    void flow.setCenter(node.position.x + node.width! / 2, node.position.y + node.height! / 2,
      { zoom: animated ? Math.max(.78, flow.getZoom()) : 1, duration: animated ? duration() : 0 })
  }, [active, flow])
  useEffect(() => {
    if (!width || !height || !ready || !nodes.length) return
    const previous = previousNodes.current
    previousNodes.current = nodes
    const last = viewport.current
    if (last && last.width === width && last.height === height && last.active === active &&
        last.focus === focus && last.count === nodes.length && last.manual === !!Object.keys(positions).length) {
      const opened = nodes.find((n, i) => n.type === 'turn' && n.data.expanded &&
        previous[i]?.id === n.id && previous[i]?.type === 'turn' && !previous[i].data.expanded)
      if (opened) reveal(opened)
      return
    }
    if (active && !nodes.some(n => n.id === active)) return
    function reveal(node: MapNode) {
      const { x, y, zoom } = flow.getViewport()
      const left = node.position.x * zoom + x
      const top = node.position.y * zoom + y
      const dx = revealAxis(left, node.width! * zoom, 20, width - 20)
      const dy = revealAxis(top, node.height! * zoom, 64, height - 68)
      if (dx || dy) void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: duration() })
    }
    const frame = requestAnimationFrame(() => {
      const manual = !!Object.keys(positions).length
      viewport.current = { width, height, active, focus, count: nodes.length, manual }
      const note = editing && flow.getNode(editing)
      if (note && last?.count !== nodes.length) {
        void flow.setCenter(note.position.x + noteSize.width / 2, note.position.y + noteSize.height / 2 + (active ? 0 : 74), { zoom: 1, duration: duration() })
        return
      }
      const reflow = !last || width !== last.width || height !== last.height || focus !== last.focus ||
        (last.manual && !manual) || last.count !== nodes.length
      if (reflow) {
        const all = flow.getNodesBounds(nodes)
        const fit = Math.min(1, (width - 64) / all.width, (height - 140) / all.height)
        if (fit > .58) {
          void flow.setCenter(all.x + all.width / 2, all.y + all.height / 2, { zoom: fit })
          return
        }
      }
      const node = active ? flow.getNode(active) : undefined
      if (!node || !last) return center(false)
      reveal(node)
    })
    return () => cancelAnimationFrame(frame)
  }, [flow, ready, width, height, nodes, active, center, focus, positions, editing])
  return <ReactFlow<MapNode>
    nodeTypes={nodeTypes} nodes={nodes} edges={edges} onNodesChange={onNodesChange}
    onNodeClick={(_, n) => { if (n.type === 'turn') select(n.id) }}
    nodesDraggable={!focus} onNodeDragStop={(_, n) => moved(n.id, n.position)}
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
  const { canvas, expand, pin, update } = props
  const handlers = useRef(props)
  useLayoutEffect(() => { handlers.current = props }, [props])
  const select = useCallback((id: TurnId) => handlers.current.select(id), [])
  const fold = useCallback((id: TurnId) => handlers.current.fold(id), [])
  const ask = useCallback((note: Note) => handlers.current.ask(note), [])
  const actions = useMemo(() => ({ canvas, expand, fold, pin, select }), [canvas, expand, fold, pin, select])
  const tools = useMemo(() => ({ update, ask, select }), [update, ask, select])
  return <Actions.Provider value={actions}><NoteContext.Provider value={tools}>
    <ReactFlowProvider><View {...props} /></ReactFlowProvider>
  </NoteContext.Provider></Actions.Provider>
}
