import { anchorAt, locate, type Anchor, type Mark } from '../core/quote.ts'

export function readSelection(root: HTMLElement, selection = window.getSelection()) {
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return
  const before = document.createRange()
  before.selectNodeContents(root)
  before.setEnd(range.startContainer, range.startOffset)
  const offset = before.toString().length
  const anchor = anchorAt(root.textContent, offset, offset + range.toString().length)
  if (anchor) return { anchor, rect: range.getBoundingClientRect() }
}

// Native Highlights paint across Markdown elements without mutating the DSH renderer's DOM.
export function rangeIn(root: HTMLElement, anchor: Anchor) {
  const offset = locate(root.textContent, anchor)
  if (offset < 0) return
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let pos = 0
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const next = pos + (node as Text).length
    if (offset >= pos && offset < next) range.setStart(node, offset - pos)
    const end = offset + anchor.text.length
    if (end <= next) { range.setEnd(node, end - pos); return range }
    pos = next
  }
}

export function paint(ranges: Range[], name: string) {
  if (!ranges.length || !CSS.highlights) return
  const set = CSS.highlights.get(name) ?? new Highlight()
  ranges.forEach(r => set.add(r))
  CSS.highlights.set(name, set)
  return () => {
    ranges.forEach(r => set.delete(r))
    if (!set.size) CSS.highlights.delete(name)
  }
}

export function markText(root: HTMLElement, anchors: Anchor[], name: string) {
  return paint(anchors.map(a => rangeIn(root, a)).filter(r => r !== undefined), name)
}

// Highlight ranges are painted by the browser and have no DOM element to receive a click.
export function bindMarks(root: HTMLElement, marks: Mark[], open: (mark: Mark, e: MouseEvent) => void) {
  const active = marks.filter(m => m.underline !== false)
  if (!active.length) return
  const hits = active.map(mark => ({ mark, range: rangeIn(root, mark) }))
    .sort((a, b) => a.mark.text.length - b.mark.text.length)
  const clear = paint(hits.map(h => h.range).filter(r => r !== undefined), 'adhdcanvas')
  function click(e: MouseEvent) {
    if (e.defaultPrevented || !window.getSelection()?.isCollapsed || (e.target as Element).closest('a,button,input,textarea')) return
    const hit = hits.find(({ range }) => range && Array.from(range.getClientRects()).some(rect =>
      e.clientX >= rect.left && e.clientX < rect.right && e.clientY >= rect.top && e.clientY < rect.bottom))
    if (hit) open(hit.mark, e)
  }
  root.addEventListener('click', click)
  return () => { clear?.(); root.removeEventListener('click', click) }
}

export function reveal(root: HTMLElement, anchor: Anchor) {
  const range = rangeIn(root, anchor)
  if (!range) return false
  const scroller = root.closest('.ac-document')
  if (scroller) {
    const rect = range.getBoundingClientRect()
    const area = scroller.getBoundingClientRect()
    const scale = area.width / (scroller as HTMLElement).offsetWidth || 1
    scroller.scrollBy({ top: (rect.top - area.top - area.height * .36) / scale,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }
  return true
}

export function currentSelection() {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const node = selection.getRangeAt(0).commonAncestorContainer
  const parent = node instanceof Element ? node : node.parentElement
  const seat = parent?.closest<HTMLElement>('[data-chat-flow-kind="assistant-step"][data-chat-turn]')
  const root = parent?.closest<HTMLElement>('[data-text-interaction-source]') ?? seat
  if (!seat || !root) return
  const selected = readSelection(root, selection)
  const turn = Number(seat.dataset.chatTurn)
  if (selected && Number.isInteger(turn)) return { anchor: selected.anchor, turn, root }
}
