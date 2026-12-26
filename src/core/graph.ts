import type { Turn, TurnId } from './turn.ts'

export type Point = { x: number; y: number }
export type Card = { turn: Turn; parent?: TurnId; position: Point }

export const cardSize = { width: 272, height: 148 }
export const step = { x: cardSize.width + 70, y: cardSize.height + 44 }

export function timeline(turns: Turn[]): Card[] {
  return turns.map((turn, index) => ({
    turn, parent: turns[index - 1]?.id,
    position: { x: index * step.x, y: 0 },
  }))
}
