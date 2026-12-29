import type { PaperRef } from './paper.ts'
import type { Extract } from '../core/extracts.ts'
import type { Link, Point, Sizes } from '../core/graph.ts'
import type { Anchor, Mark } from '../core/quote.ts'
import type { TurnId } from '../core/turn.ts'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

export const canvasPath = '/api/adhdcanvas/state'
export const reviewPath = '/api/adhdcanvas/review-session'
export type Note = { paper?: PaperRef; id: string; from?: TurnId; quote?: Mark; text: string }
export type Preferences = {
  extracts?: Extract[]
  titles?: Record<TurnId,string>
  inputs?: Record<TurnId, TurnId[]>
  quotes?: Record<TurnId, Anchor>
  notes?: Note[]
  positions: Record<TurnId, Point>
  selected?: TurnId
  history?: Record<string, number>
  folded?: TurnId[]
  pins?: TurnId[]
  sizes?: Sizes
}

export type Phase = 'preparing' | 'auditing' | 'checking' | 'done' | 'failed' | 'cancelled'
export type RecordRef = { id: SessionId; cut: number; phase: Phase; sourceEnd: number }

// Only navigation, annotations and references belong here. Session bodies are always read via DSH.
export type Entry =
  | { kind: 'board'; id: string; value: Preferences }
  | { kind: 'link'; id: string; value: Link }
  | { kind: 'marks'; id: string; value: Mark[] }
  | { kind: 'review'; id: string; value: RecordRef }
  | { kind: 'audit'; id: 'auto'; value: boolean }
export type Snapshot = { revision: string; entry: Entry }
export type Change = Snapshot & { base: string | null }
export function keyOf(entry: Pick<Entry, 'kind' | 'id'>) { return entry.kind + ':' + entry.id }
