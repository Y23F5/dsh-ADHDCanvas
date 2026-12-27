import { memo, useEffect, useState, type ReactNode, useSyncExternalStore } from 'react'
import { ToolResult } from './ToolResult.tsx'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { argumentsOf, callsOf, duration, subject, type Activity, type Call } from '../core/activity.ts'
import type { Host, SessionId } from '../dsh/contract.ts'

const label = { preparing: '接收参数', running: '执行中', done: '完成', error: '失败', interrupted: '中断' }
const retries = { scheduled: '等待重试', started: '已重试', cancelled: '已取消' }

function Time({ item }: { item: Call }) {
  const live = item.status === 'running'
  const [now, update] = useState(Date.now)
  useEffect(() => {
    if (!live) return
    const timer = window.setInterval(() => update(Date.now()), 250)
    return () => clearInterval(timer)
  }, [live])
  if (item.start === undefined || (!live && item.end === undefined)) return null
  return <time>{duration((item.end ?? now) - item.start)}</time>
}

// Keep large tool results out of the DOM until the disclosure is actually opened.
function Disclosure({ title, children, className }: { title: ReactNode; children: ReactNode; className?: string }) {
  const [open, expand] = useState(false)
  return <details className={className} onToggle={e => expand(e.currentTarget.open)}>
    <summary>{title}</summary>
    {open && children}
  </details>
}

function Input({ raw }: { raw: string }) {
  const args = argumentsOf(raw)
  return <pre>{args ? JSON.stringify(args, null, 2) : raw}</pre>
}

function Step({ item }: { item: Activity }) {
  if (item.kind === 'retry') return <Disclosure title={<>
    <span data-state="error">第 {item.attempt} 次 · {retries[item.status]}</span>
    <time>等待 {duration(item.delay)}</time>
  </>}><pre>{item.message}</pre></Disclosure>
  if (item.kind !== 'tool') return <Disclosure title={item.kind === 'thought' ? '思考' : '执行说明'}>
    <pre>{item.text}</pre>
  </Disclosure>
  return <Disclosure title={<>
    <strong>{item.name}</strong>
    <span className="ac-tool-target">{subject(item.input)}</span>
    <span data-state={item.status}>{label[item.status]}</span>
    <Time item={item} />
  </>}>
    <div className="ac-call">
      {item.input && <><small>参数</small><Input raw={item.input} /></>}
      {item.children.map(child => <Step key={child.id} item={child} />)}
      {item.error && <div role="alert">{item.error}</div>}
      {item.output !== undefined && <><small>{item.status === 'error' ? '错误' : '结果'}</small>
        <ToolResult call={item} /></>}
    </div>
  </Disclosure>
}

export const ActivityLog = memo(function ActivityLog({ steps }: { steps: Activity[] }) {
  if (!steps.length) return null
  const calls = [...callsOf(steps)]
  const failed = calls.filter(c => c.status === 'error').length
  const active = calls.findLast(c => c.status === 'running' || c.status === 'preparing')
  const attempts = steps.filter(step => step.kind === 'retry').length
  const title = [steps.some(step => step.kind === 'thought') && '思考',
    calls.length && calls.length + ' 次工具调用', attempts && attempts + ' 次重试'].filter(Boolean).join(' · ')
  if (steps.length === 1 && steps[0]?.kind === 'thought')
    return <div className="ac-log"><Step item={steps[0]} /></div>
  return <Disclosure className="ac-log" title={<>
    {title || '执行过程'}
    {active && <span data-state="running">{active.name} · {label[active.status]}</span>}
    {!!failed && <span data-state="error">{failed} 次失败</span>}
  </>}>
    <div className="ac-steps">
      {steps.map(step => <Step key={step.kind + ':' + step.id} item={step} />)}
    </div>
  </Disclosure>
})

export function Interaction({ host, id }: { host: Host; id: SessionId }) {
  const pending = host.uiSession.pendingInteractions
  const map = useSyncExternalStore(pending.subscribe, pending.getSnapshot)
  if (!map.has(id)) return null
  return <Button variant="outline" size="sm" onClick={() => host.uiWorkspace.openSession(id)}>
    在 DSH 处理待确认请求
  </Button>
}
