export type Annotation = { text: string; note: string; path?: string }

// dsh-annotation 1.4 stores an independent pending list for each session.
export function pendingAnnotations(session: string, read: (key: string) => string | null) {
  try {
    const data: unknown = JSON.parse(read('dsh.annotation.pending.v1.' + encodeURIComponent(session)) ?? '[]')
    if (!Array.isArray(data)) return []
    return data.flatMap((item): Annotation[] => {
      if (typeof item?.id !== 'string' || typeof item.text !== 'string' || !item.text.trim()) return []
      const entry: Annotation = { text: item.text.trim(), note: typeof item.note === 'string' ? item.note.trim() : '' }
      if (typeof item.sourcePath === 'string' && item.sourcePath) entry.path = item.sourcePath
      return [entry]
    })
  } catch { return [] }
}

export function annotationText(item: Annotation, quote?: string) {
  if (!item.path && quote === item.text && item.note) return item.note
  return [item.path && '[' + item.path + ']', '「' + item.text + '」', item.note].filter(Boolean).join('\n')
}

// Only unwrap a complete numbered block. The underlying DSH message stays intact.
export function readAnnotationBlock(input: string) {
  if (!/^(我批注了以下|I annotated the following |Я аннотировал следующие )/.test(input)) return
  const blocks = input.replace(/\r\n/g, '\n').split('\n\n')
  const end = blocks.findIndex((part, i) => i > 1 && /^(请用|请按|Please respond to each |Ответьте на каждую )/.test(part) && part.includes('Annotation '))
  if (end < 2) return
  const annotations: Annotation[] = []
  for (let i = 1; i < end; i++) {
    const part = blocks[i]!
    const prefix = i + '. '
    if (!part.startsWith(prefix)) return
    const lines = part.slice(prefix.length).split('\n')
    if (lines.slice(1).some(line => !line.startsWith('   '))) return
    const index = lines.findIndex(line => /^   (批注：|Note: |Примечание: )/.test(line))
    const note = index < 0 ? '' : lines.splice(index).join('\n').replace(/^   (批注：|Note: |Примечание: )/, '').replace(/\n    /g, '\n')
    annotations.push({ text: lines.join('\n').replace(/\n   /g, '\n'), note })
  }
  const tail = blocks.slice(end + 1).join('\n\n')
  if (!tail && blocks[end]!.includes('Annotation N')) return { annotations, question: '' }
  const marker = /^(?:提问：|问题：|Ask:|Вопрос:)\n/.exec(tail)
  if (marker) return { annotations, question: tail.slice(marker[0].length) }
}
