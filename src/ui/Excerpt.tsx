import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Anchor } from '../core/quote.ts'
import { rangeIn } from './ranges.ts'

export const labels = { code: { copyLabel: '复制', copiedLabel: '已复制' }, footnotes: '脚注' }

// Keep the exact text locator for navigation. The small display copy is derived
// from the rendered selection, so inline markup and math survive a round trip.
export function excerptMarkdown(root: HTMLElement | null, anchor: Anchor) {
  if (!root) return
  const range = rangeIn(root,anchor)
  if (!range) return
  const formula = (node:Node) => node.parentElement?.closest('.katex-display') ?? node.parentElement?.closest('.katex')
  const first = formula(range.startContainer), last = formula(range.endContainer)
  if (first) range.setStartBefore(first)
  if (last) range.setEndAfter(last)
  const fragment = range.cloneContents()
  // cloneContents excludes the common ancestor, including a fully selected
  // piece of inline code or emphasis.
  const common = range.commonAncestorContainer
  let element = common instanceof Element ? common : common.parentElement
  while (element && element !== root) {
    if (element.matches('strong,em,del,code,pre')) {
      const wrap = element.cloneNode()
      wrap.appendChild(fragment)
      fragment.append(wrap)
    }
    element = element.parentElement
  }
  if (!fragment.querySelector('strong,em,del,code,pre,.katex,br')) return
  function serialize(node:Node):string {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/([\\`*_[\]~$<>#!|])/g,'\\$1')
    if (!(node instanceof Element)) return ''
    if (node.classList.contains('katex') || node.classList.contains('katex-display')) {
      const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim()
      if (tex) return node.classList.contains('katex-display') ? '\n$$\n' + tex + '\n$$\n' : '$' + tex + '$'
    }
    if (node.tagName === 'BR') return '  \n'
    if (node.tagName === 'CODE' || node.tagName === 'PRE') {
      const text = node.textContent
      let longest = 0
      for (const match of text.matchAll(/`+/g)) longest = Math.max(longest,match[0].length)
      const ticks = '`'.repeat(longest + 1)
      if (node.tagName === 'CODE' && !text.includes('\n')) return ticks + ' ' + text + ' ' + ticks
      const fence = ticks.padEnd(3,'`')
      return '\n' + fence + '\n' + text + '\n' + fence + '\n'
    }
    const text = Array.from(node.childNodes,serialize).join('')
    const delimiter = node.tagName === 'STRONG' ? '**' : node.tagName === 'EM' ? '*' : node.tagName === 'DEL' ? '~~' : ''
    return delimiter + text + delimiter
  }
  return Array.from(fragment.childNodes,serialize).join('').trim() || undefined
}

export function Excerpt({markdown,text}: {markdown?:string; text:string}) {
  return markdown ? <MarkdownText text={markdown} labels={labels} variant="compact" /> : <p>{text}</p>
}
