import { useSyncExternalStore } from 'react'
import type { Canvas } from '../dsh/board.ts'
import type { Turn } from '../core/turn.ts'

export function Source({ canvas, turn, compact }: { canvas: Canvas; turn: Turn; compact?: boolean }) {
  const store = canvas.sources.provider
  const source = useSyncExternalStore(store.subscribe, store.getSnapshot)
  if (!source) return null
  return <source.View session={turn.session} turn={turn.number} seq={turn.startSeq} question={turn.question} compact={compact} />
}
