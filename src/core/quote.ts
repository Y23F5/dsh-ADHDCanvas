import { readAnnotationBlock, type Annotation } from './annotation.ts'

export type Anchor = {
  text: string
  offset: number
  prefix: string
  suffix: string
}

export type Mark = Anchor & { note?: string; underline?: boolean }

// Only the locator belongs to a fork. Notes are attached to a prompt separately.
export function locator({ text, offset, prefix, suffix }: Anchor): Anchor {
  return { text, offset, prefix, suffix }
}

export function sameAnchor(a: Anchor, b: Anchor) {
  return a.offset === b.offset && a.text === b.text
}

export function matchingMark(marks: readonly Mark[], selection: Anchor, body: string) {
  return marks.find(mark => mark.text === selection.text && locate(body, mark) === selection.offset)
}

export function editMark(list: Mark[], at: Anchor, change: { underline: boolean } | { note: string }) {
  const current = list.find(m => sameAnchor(m, at))
  const next: Mark = { ...(current ?? locator(at)), ...change }
  if (!next.note?.trim()) delete next.note
  else next.note = next.note.trim()
  if (!next.note && next.underline === false) return list.filter(m => m !== current)
  if (!current && !next.note && !('underline' in change)) return list
  return current ? list.map(m => m === current ? next : m) : [...list, next]
}

export function anchorAt(body: string, start: number, end: number): Anchor | undefined {
  const selection = body.slice(start, end)
  const text = selection.trim()
  if (!text) return
  const offset = start + selection.indexOf(text)
  const right = offset + text.length
  return { text, offset, prefix: body.slice(Math.max(0, offset - 32), offset), suffix: body.slice(right, right + 32) }
}

export function locate(body: string, anchor: Anchor) {
  const { text, prefix, suffix, offset } = anchor
  if (!text) return -1
  let best = -1
  let score = -1
  let tied = false
  for (let i = body.indexOf(text); i >= 0; i = body.indexOf(text, i + 1)) {
    const end = i + text.length
    let left = 0, right = 0
    while (left < prefix.length && prefix[prefix.length - left - 1] === body[i - left - 1]) left++
    while (right < suffix.length && suffix[right] === body[end + right]) right++
    const quality = (left + right) * 2 + Number(offset === i)
    if (quality > score) { score = quality; best = i; tied = false }
    else if (quality === score) tied = true
  }
  return tied ? -1 : best
}

export function withQuote(text: string, anchor?: Anchor) {
  return anchor ? '> ' + anchor.text.replace(/\r?\n/g, '\n> ') + '\n\n' + text : text
}

export function withoutQuote(question: string, anchor?: Anchor) {
  const prefix = withQuote('', anchor)
  return question.startsWith(prefix) ? question.slice(prefix.length) : question
}

export function correctionQuote(edits: readonly { before: string; after: string }[]) {
  const flat = (s: string) => s.trim().replace(/\s+/g, ' ')
  return edits.map(edit => '> 上轮修订 · ' + flat(edit.before) + ' → ' + flat(edit.after)).join('\n')
}

const notePrefix = '备注 · '
export function noteText(note: string) {
  return notePrefix + note.replace(/\r\n?/g, '\n')
}

export function withNotes(text: string, notes: readonly string[]) {
  return [...notes.map(note => '> ' + noteText(note).replace(/\n/g, '\n> ')), text].join('\n\n')
}

export function separateQuestion(question: string, anchor?: Anchor) {
  const result: { text: string; notes?: string[]; correction?: string; annotations?: Annotation[] } = { text: withoutQuote(question, anchor) }
  const block = readAnnotationBlock(result.text)
  if (block) {
    result.annotations = block.annotations
    result.text = block.question || '查看 ' + block.annotations.length + ' 条批注'
  }
  while (result.text.startsWith('> ' + notePrefix)) {
    const end = result.text.indexOf('\n\n')
    if (end < 0) break
    const lines = result.text.slice(0, end).split('\n')
    if (!lines.every(line => line.startsWith('> '))) break
    const note = lines.map(line => line.slice(2)).join('\n').slice(notePrefix.length)
    if (!note.trim()) break
    result.notes ??= []
    result.notes.push(note)
    result.text = result.text.slice(end + 2)
  }
  const end = result.text.indexOf('\n\n')
  const prefix = result.text.slice(0, end)
  if (end > 0 && prefix.split('\n').every(line => line.startsWith('> 上轮修订 · ') && line.includes(' → '))) {
    result.correction = prefix
    result.text = result.text.slice(end + 2)
  }
  return result
}
