import { memo, useCallback, useEffect, useMemo, useRef } from 'react'
import {
  Background, Handle, Position, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow,
  useStore, type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import {
  Button, IconFullscreenOutlineRegular, IconGoalOutlineRegular, IconPlusOutlineRegular, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { cardSize, type Card, type Point } from '../core/graph.ts'
import { withoutQuote } from '../core/quote.ts'
import { preview, type Turn, type TurnId } from '../core/turn.ts'

type MapNode = Node<{ turn: Turn; question: string; version: string }, 'turn'>
type MapProps = {
  cards: Card[]
  active?: TurnId
  select: (id: TurnId) => void
  positions: Record<TurnId, Point>
  moved: (id: TurnId, point: Point) => void
}

const states = { running: '生成中', stopped: '已停止', error: '生成失败', done: '' }

const TurnCard = memo(function TurnCard({ data: { turn, question, version }, selected }: NodeProps<MapNode>) {
  const small = useStore(s => s.transform[2] < .56)
  return <div className="ac-card" data-active={selected || undefined} data-compact={small || undefined}>
    <Handle type="target" position={Position.Left} />
    <div className="ac-meta">
      <span>第 {turn.number} 轮{version}</span>
      <span data-state={turn.state}>{states[turn.state] || turn.model}</span>
    </div>
    <strong>{preview(question) || '继续对话'}</strong>
    <p>{preview(turn.answer || turn.error || states[turn.state])}</p>
    <Handle type="source" position={Position.Right} />
  </div>
})

const nodeTypes = { turn: TurnCard }
const options = { hideAttribution: true }
const accessibility = {
  'node.a11yDescription.default': '按回车阅读当前节点，用方向键移动。',
  'node.a11yDescription.keyboardDisabled': '按回车阅读当前节点。',
}
const duration = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240

function View({ cards, active, select, positions, moved }: MapProps) {
  const flow = useReactFlow<MapNode>()
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>([])
  const width = useStore(s => s.width)
  const height = useStore(s => s.height)
  const ready = useStore(s => !!s.panZoom)
  const viewport = useRef<{ width: number; height: number; active?: string }>(undefined)
  const edges = useMemo<Edge[]>(() => cards.flatMap(card => card.parent ? [{
    id: card.turn.id, style: card.branch ? { strokeDasharray: '6 5' } : undefined, source: card.parent, target: card.turn.id,
    ariaLabel: '连接到第 ' + card.turn.number + ' 轮',
    className: card.turn.id === active ? 'ac-line-active' : '',
  }] : []), [cards, active])
  useEffect(() => {
    setNodes(previous => {
      const byId = new Map(previous.map(node => [node.id, node]))
      return cards.map(({ turn, position, quote, versions }) => {
        const version = versions.length > 1 ? ' · 版本 ' + (versions.indexOf(turn.id) + 1) : ''
        const question = withoutQuote(turn.question, quote)
        const prev = byId.get(turn.id)
        const point = positions[turn.id] ?? position
        const selected = active === turn.id
        if (prev && prev.data.turn === turn && prev.data.version === version && prev.selected === selected &&
          (prev.dragging || (prev.position.x === point.x && prev.position.y === point.y))) return prev
        return {
          ...prev, id: turn.id, selected, data: { turn, question, version }, type: 'turn',
          position: prev?.dragging ? prev.position : point,
          ...cardSize, ariaLabel: question || '继续对话',
        }
      })
    })
  }, [setNodes, cards, active, positions])
  const center = useCallback((animated: boolean) => {
    const node = active ? flow.getNode(active) : undefined
    if (!node) return
    void flow.setCenter(node.position.x + cardSize.width / 2, node.position.y + cardSize.height / 2,
      { zoom: animated ? Math.max(.78, flow.getZoom()) : 1, duration: animated ? duration() : 0 })
  }, [active, flow])
  useEffect(() => {
    if (!width || !height || !ready || !nodes.length) return
    const last = viewport.current
    if (last && last.width === width && last.height === height && last.active === active) return
    const frame = requestAnimationFrame(() => {
      viewport.current = { width, height, active }
      const all = flow.getNodesBounds(nodes)
      const fit = Math.min(1, (width - 64) / all.width, (height - 140) / all.height)
      const zoom = flow.getZoom()
      const node = active ? flow.getNode(active) : undefined
      if (!last || width !== last.width || height !== last.height) {
        if (fit > .58) {
          void flow.setCenter(all.x + all.width / 2, all.y + all.height / 2, { zoom: fit })
          return
        }
      } else if (node) {
        const view = flow.getViewport()
        const x = node.position.x * zoom + view.x
        const y = node.position.y * zoom + view.y
        if (x >= 16 && y >= 64 && x + cardSize.width * zoom < width - 16 &&
          y + cardSize.height * zoom < height - 68 && zoom >= .65) return
      }
      center(!!last && width === last.width)
    })
    return () => cancelAnimationFrame(frame)
  }, [flow, ready, width, height, nodes, active, center])
  return <ReactFlow<MapNode>
    nodeTypes={nodeTypes} nodes={nodes} edges={edges} onNodesChange={onNodesChange}
    onNodeClick={(_, n) => select(n.id)}
    onNodeDragStop={(_, n) => moved(n.id, n.position)}
    nodesFocusable elementsSelectable={false} edgesReconnectable={false} selectionOnDrag={false}
    onKeyDown={e => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('.react-flow__node')?.dataset.id
      if (id && e.key === 'Enter') select(id)
    }}
    nodesConnectable={false} edgesFocusable={false} deleteKeyCode={null}
    minZoom={.18} maxZoom={1.6} onlyRenderVisibleElements
    proOptions={options} ariaLabelConfig={accessibility} panOnScroll zoomOnDoubleClick={false}
  >
    <Background gap={22} size={1} color="var(--ac-grid)" />
    <div className="ac-map-controls nodrag nopan">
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

export function CanvasMap(props: MapProps) {
  return <ReactFlowProvider><View {...props} /></ReactFlowProvider>
}
