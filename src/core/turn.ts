import type { Activity } from './activity.ts'

export type TurnId = string

export type Turn = {
  id: TurnId
  session: string
  number: number
  startSeq?: number
  replayCut?: number
  endSeq?: number
  question: string
  attachments?: boolean
  answer: string
  activity: Activity[]
  model?: string
  state: 'running' | 'done' | 'error' | 'stopped'
  error?: string
}

export function turnId(session: string, number: number): TurnId {
  return session + ':' + number
}

export function preview(text: string) {
  return text.slice(0, 460).replace(/!?(?:\[([^\]]+)\])\([^)]+\)/g, '$1')
    .replace(/(?:^|\n)\s*(?:#{1,6}|>|- |\d+\. )\s*/g, ' ')
    .replace(/[\x60*_~]{1,3}/g, '').replace(/\s+/g, ' ').trim()
}
