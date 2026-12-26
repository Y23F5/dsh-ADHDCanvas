import { memo, useLayoutEffect, useRef } from 'react'
import { Handle, Position, useReactFlow, type Node, type NodeProps } from '@xyflow/react'
import { Button, IconBranchOutlineRegular, IconCloseOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { BranchDraft, Canvas } from '../dsh/board.ts'
import type { SessionId } from '../dsh/contract.ts'
import type { Turn } from '../core/turn.ts'
import { Composer } from './Composer.tsx'

export type BranchNode = Node<{
  canvas: Canvas
  draft: BranchDraft
  source: Turn
  focusInput: boolean
  focused: () => void
}, 'branch'>

export const BranchEditor = memo(function BranchEditor({ data }: NodeProps<BranchNode>) {
  const { canvas, draft, source, focusInput, focused } = data
  const flow = useReactFlow()
  const root = useRef<HTMLDivElement>(null)
  const locked = draft.sending || (!!draft.target && !draft.error)
  useLayoutEffect(() => {
    if (!focusInput) return
    root.current?.querySelector('textarea')?.focus({ preventScroll: true })
    const frame = requestAnimationFrame(focused)
    return () => cancelAnimationFrame(frame)
  }, [focusInput, focused])
  return <div className="ac-branch" ref={root} onClick={e => e.stopPropagation()}>
    <Handle type="target" position={Position.Left} />
    <div className="ac-branch-title">
      <IconBranchOutlineRegular size={16} />分支提问
      <span>来自第 {source.number} 轮</span>
      {draft.target && draft.error && <Button className="nodrag nopan" size="sm"
        onClick={() => canvas.host.uiWorkspace.openSession(draft.target!)}>打开会话</Button>}
      <Button className="nodrag nopan" size="sm" aria-label={draft.target ? '关闭草稿' : '取消分支提问'} title={draft.target ? '关闭草稿' : '取消分支提问'}
        disabled={locked} onClick={() => canvas.closeBranch(draft.id)}><IconCloseOutlineRegular /></Button>
    </div>
    <div className="ac-branch-content nodrag nopan nowheel">
      <Composer session={source.session as SessionId} canvas={canvas} turn={source} branch={draft}
        leaf={false} running={false} sent={target => canvas.updateBranch(draft.id, {
          sending: false, target, position: flow.getNode(draft.id)?.position ?? draft.position,
        })} />
    </div>
  </div>
})
