export interface Call {
  kind: 'tool'
  id: string
  name: string
  input: string
  status: 'preparing' | 'running' | 'done' | 'error' | 'interrupted'
  start?: number
  end?: number
  output?: string
  error?: string
  children: Call[]
}

export type Activity = Call | {
  kind: 'thought' | 'progress'
  id: string
  text: string
} | {
  kind: 'retry'
  id: string
  attempt: number
  delay: number
  message: string
  status: 'scheduled' | 'started' | 'cancelled'
}

export function* callsOf(steps: readonly Activity[]): Iterable<Call> {
  for (const step of steps) if (step.kind === 'tool') {
    yield step
    yield* callsOf(step.children)
  }
}

export function duration(ms: number) {
  const value = Math.max(0, ms)
  return value < 1000 ? Math.round(value) + ' ms' : (value / 1000).toFixed(1) + ' s'
}

export function argumentsOf(raw: string) {
  try {
    const data: unknown = JSON.parse(raw)
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>
  } catch { /* Host may still be streaming the argument object. */ }
  return undefined
}

export function subject(raw: string) {
  const data = argumentsOf(raw)
  if (!data) return ''
  for (const key of ['file_path', 'path', 'url', 'query', 'pattern', 'description', 'name', 'command']) {
    const value = data[key]
    if (typeof value !== 'string') continue
    if (key === 'file_path' || key === 'path') {
      const parts = value.split(/[\\/]/).filter(Boolean)
      return parts.slice(-2).join('/') || value
    }
    return value.slice(0, 140).replace(/\s+/g, ' ')
  }
  return ''
}
