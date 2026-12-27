import { useState } from 'react'
import type { Call } from '../core/activity.ts'
import { subject } from '../core/activity.ts'
import { readResult } from '../core/readResult.ts'

function Result({ name, output, excerpt }: { name:string; output:string; excerpt?:string }) {
  const file = readResult(name, output)
  if (!file) {
    const match = excerpt && output.indexOf(excerpt)
    if (excerpt && typeof match === 'number' && match >= 0)
      return <pre>{output.slice(0,match)}<mark>{excerpt}</mark>{output.slice(match+excerpt.length)}</pre>
    return <>{excerpt && <blockquote>{excerpt}</blockquote>}<pre>{output || '执行结束，返回内容为空'}</pre></>
  }
  const { lines, truncated } = file
  const numbered = lines.map(l => l.number + ': ' + l.text).join('\n')
  const start = excerpt ? numbered.indexOf(excerpt.replaceAll('\r\n','\n')) : -1
  const end = start + (excerpt?.replaceAll('\r\n','\n').length ?? 0)
  let pos = 0
  return <>
    {excerpt && start < 0 && <blockquote>{excerpt}</blockquote>}
    {lines.length ? <pre className="ac-file-lines" title={file.path}>{lines.map(line => {
      const from = pos + String(line.number).length + 2
      const to = from + line.text.length
      const hit = start >= 0 && start < to && end > pos
      pos = to + 1
      return <span key={line.number} data-line={line.number} data-hit={hit || undefined}>{line.text}{'\n'}</span>
    })}</pre> : <small>空文件</small>}
    {truncated && <small>部分内容</small>}
  </>
}

export function ToolResult({call}: {call:Call}) {
  return <Result name={call.name} output={call.output ?? ''} />
}

export function EvidenceDetails({call, excerpt, name}: {call?:Call; excerpt?:string; name:string}) {
  const [open, show] = useState(false)
  const target = call && subject(call.input)
  return <details className="ac-log" onToggle={e => show(e.currentTarget.open)}>
    <summary>
      {call ? name === 'read' ? '读取文件' : name : '记录暂不可用'}
      {target && <span className="ac-tool-target" title={target}>{name === 'read' ? target.split('/').at(-1) : target}</span>}
    </summary>
    {open && (call?.output ? <Result name={name} output={call.output} excerpt={excerpt} />
      : excerpt && <blockquote>{excerpt}</blockquote>)}
  </details>
}
