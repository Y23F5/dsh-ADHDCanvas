import type { Viewport } from '@xyflow/react'
import type { Anchor } from '../core/quote.ts'
import { markText, rangeIn } from './ranges.ts'

export type Place = {
  turn: string
  anchor?: Anchor
  article?: string
  view: 'original' | 'reader' | 'node'
  scroll?: number
  relative?: number
  camera?: Viewport
  draft?: string
  expanded: string[]
}

function find(parent: HTMLElement, view: Place['view'], turn: string) {
  const scope = view === 'original' ? '.ac-reading-stage:not([hidden]) .ac-document, .ac-questions' :
    view === 'reader' ? '.ac-reader' : '.ac-card'
  return [...parent.querySelectorAll<HTMLElement>(':is(' + scope + ') [data-ac-answer]')]
    .find(el => el.dataset.acAnswer === turn)
}

export function location(parent: HTMLElement | null, turn: string, anchor: Anchor | undefined,
  article: string | undefined, camera?: Viewport): Place {
  const view = article ? 'original' : parent && find(parent,'reader',turn) ? 'reader' : 'node'
  const body = parent && find(parent, view,turn)
  const area = body?.closest<HTMLElement>('.ac-document')
  const range = body && anchor && rangeIn(body,anchor)
  const relative = area && range ? (range.getBoundingClientRect().top - area.getBoundingClientRect().top) / (area.getBoundingClientRect().height || 1) : undefined
  const expanded = area ? [...area.querySelectorAll('details')].flatMap((el,i) => el.open ? [String(i)] : []) : []
  return { turn, anchor, article, camera, view, scroll:area?.scrollTop, relative, expanded }
}

export function resume(parent: HTMLElement, place: Place) {
  let raf = 0, tries = 0
  let clear: (() => void) | undefined
  function position() {
    const root = find(parent,place.view,place.turn)
    const area = root?.closest<HTMLElement>('.ac-document')
    if (!area || !root || !area.clientHeight) {
      if (++tries < 18) raf = requestAnimationFrame(position)
      return
    }
    area.querySelectorAll('details').forEach((el,i) => {
      if (place.expanded.includes(String(i))) el.open = true
    })
    const anchor = place.anchor
    const range = anchor && rangeIn(root,anchor)
    if (range && anchor) {
      const box = area.getBoundingClientRect()
      const y = place.relative ?? .33
      area.scrollTop += (range.getBoundingClientRect().top - box.top - box.height * y) * area.offsetHeight / box.height
      clear = markText(root,[anchor],'adhdcanvas-focus')
    } else if (place.scroll !== undefined) area.scrollTop = place.scroll
  }
  raf = requestAnimationFrame(() => { raf = requestAnimationFrame(position) })
  return () => { cancelAnimationFrame(raf); clear?.() }
}
