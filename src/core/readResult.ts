// DSH tool-fs/read-render wraps numbered lines, including empty ones. Only
// interpret the envelope at the boundaries, never tags inside file content.
export function readResult(name: string, output: string) {
  if (name !== 'read') return
  const rows = output.trimEnd().split(/\r?\n/)
  const path = /^<path>(.+)<\/path>$/.exec(rows[0] ?? '')?.[1]
  if (!path || rows[1] !== '<type>file</type>' || rows[2] !== '<content>' || rows.pop() !== '</content>') return
  const footer = rows.pop() ?? ''
  const end = /^\(End of file - total (\d+) lines\)$/.exec(footer)
  const more = /^\((?:Output capped\. )?Showing lines (\d+)-(\d+)(?: of (\d+))?\. Use offset=(\d+) to continue\.\)$/.exec(footer)
  if (!end && !more) return
  if (rows.length > 3 && rows.pop() !== '') return
  const lines: { number: number; text: string }[] = []
  let truncated = !!more
  for (let i = 3; i < rows.length; i++) {
    const row = /^([1-9]\d*): ([\s\S]*)$/.exec(rows[i]!)
    if (!row) return
    const number = Number(row[1])
    if (!Number.isSafeInteger(number) || (lines.length && number !== lines.at(-1)!.number + 1)) return
    const text = row[2]!
    truncated ||= /\.\.\. \(line truncated to \d+ chars\)$/.test(text)
    lines.push({ number, text })
  }
  const start = lines[0]?.number ?? Number(more?.[1] ?? 1)
  const last = start + lines.length - 1
  if (end && last !== Number(end[1])) return
  if (more && (start !== Number(more[1]) || last !== Number(more[2]) ||
      last + 1 !== Number(more[4]) || (more[3] && last >= Number(more[3])))) return
  return { path, lines, truncated: truncated || start > 1 }
}
