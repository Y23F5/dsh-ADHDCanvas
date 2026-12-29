import type { PaperRef } from '../dsh/paper.ts'
export type Material = { paper?: PaperRef; id: string; title: string; full: string; marked: string; text: string }
export function references(items: Material[]) {
  return items.map((m, i) => '材料 ' + (i + 1) + ' · ' + m.title + '\n' + m.text.trim())
}
export function estimate(items: Material[]) {
  const text = references(items).join('\n\n')
  const ascii = text.match(/[\x00-\x7f]/g)?.length ?? 0
  return Math.ceil(ascii / 3.5 + (text.length - ascii) * .9)
}
export function move<T>(list: T[], index: number, delta: number) {
  const next = list.slice()
  if (index >= 0 && index < next.length && index + delta >= 0 && index + delta < next.length)
    next.splice(index + delta, 0, next.splice(index, 1)[0]!)
  return next
}
