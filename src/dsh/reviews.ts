import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { auditPrompt, checkPrompt, evaluate } from '../core/review.ts'
import type { Turn, TurnId } from '../core/turn.ts'
import type { Host, SessionId } from './contract.ts'
import { Feed } from './feed.ts'
import { cancel, prompt } from './send.ts'
import { selectedModel } from './models.ts'
import { reviewPath, type Phase, type RecordRef } from './data.ts'
import { requestCanvas } from './transport.ts'
import type { Storage } from './storage.ts'
export type Review = {
  phase: Phase
  ref?: RecordRef
  report?: Turn
  check?: Turn
  error?: string
  live?: boolean
  revised?: string
}

function reviewLane(host: Host, ref: RecordRef, signal: AbortSignal, publish: (turns: Turn[]) => void) {
  return new Promise<Turn[]>((resolve, reject) => {
    function end() { feed.dispose(); signal.removeEventListener('abort', abort) }
    function abort() { end(); reject(signal.reason) }
    const feed = new Feed(host, ref.id, history => {
      if (history.loading) return
      if (history.error) { end(); reject(Error(history.error)); return }
      const turns = history.turns.slice(0, 2)
      publish(turns)
      const current = turns[ref.phase === 'checking' ? 1 : 0]
      if (!current?.endSeq || history.running) return
      end()
      resolve(turns)
    }, ref.cut, ref.cut + 1)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
  })
}

export function createReviews(host: Host, storage: Storage) {
  const { records, enabled } = storage
  const state = createSnapshotStore<Record<TurnId, Review>>({})
  const jobs = new Map<TurnId, AbortController>()
  const awaiting = new Set<Feed>()
  const restoring = new Map<TurnId, Feed>()
  const queue = new Map<TurnId, Turn>()
  let disposed = false

  function update(key: TurnId, review: Review) {
    if (disposed) return
    state.set({ ...state.getSnapshot(), [key]: review })
  }

  function watch(session: SessionId, after: number, text: string) {
    if (disposed || !enabled.getSnapshot()) return
    const feed = new Feed(host, session, history => {
      if (history.loading) return
      const turn = history.turns.find(t => t.number > after)
      if (!history.error && !turn?.endSeq) return
      feed.dispose()
      awaiting.delete(feed)
      if (turn?.state === 'done' && turn.answer && turn.question.trim() === text.trim() && enabled.getSnapshot())
        void start(turn)
    })
    awaiting.add(feed)
  }

  async function start(turn: Turn) {
    const key = turn.id
    const source = turn.session as SessionId
    if (disposed || jobs.has(key) || !turn.answer || turn.endSeq === undefined) return
    const cut = !turn.attachments && turn.replayCut !== undefined && turn.replayCut >= 0 ? turn.replayCut : turn.endSeq
    const controller = new AbortController()
    const { signal } = controller
    jobs.set(key, controller)
    let ref: RecordRef | undefined
    let history: Turn[] = []
    const publish = (turns: Turn[]) => {
      history = turns
      update(key, { phase: ref!.phase, ref, report: turns[0], check: turns[1], live: true })
    }
    function set(phase: Phase, error?: string) {
      const live = phase === 'preparing' || phase === 'auditing' || phase === 'checking'
      if (ref && !disposed) {
        ref = { ...ref, phase }
        records.set({ ...records.getSnapshot(), [key]: ref })
        storage.save({ kind: 'review', id: key, value: ref })
      }
      const audit = phase === 'done' && history[0] ? evaluate(turn.answer, history[0], history[1]) : undefined
      update(key, { phase, ref, report: history[0], check: history[1], error, live,
        revised: audit?.status === 'revised' ? audit.text : undefined })
    }
    set('preparing')
    try {
      const model = await selectedModel(host, source)
      signal.throwIfAborted()
      const response = await requestCanvas(reviewPath, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal,
        body: JSON.stringify({ sessionId: source, atSeq: cut }),
      })
      if (!response.ok) throw Error('DSH 无法创建核实侧会话')
      const { sessionId: id } = await response.json() as { sessionId: SessionId }
      if (!id || id === source) throw Error('DSH 未返回独立的核实会话')
      ref = { id, cut, phase: 'preparing', sourceEnd: turn.endSeq }
      signal.throwIfAborted()
      // Host-created children may not yet be in the client catalog.
      if (!host.sessions.list.getSnapshot().byId[id]) await host.sessions.refresh()
      signal.throwIfAborted()
      const permission = await host.remote.permissionPresets.set({ sessionId: id, preset: 'read-only' })
      if (!permission.ok) throw Error(permission.error.message)
      if (permission.value.currentValue !== 'read-only') throw Error('请检查 DSH 的只读权限配置')
      signal.throwIfAborted()
      set('auditing')
      await prompt(host, id, auditPrompt(turn.question, turn.answer), { model, signal })
      const [report] = await reviewLane(host, ref, signal, publish)
      if (!report || report.state !== 'done') throw Error(report?.error || '核实已中断')
      const result = evaluate(turn.answer, report)
      if (result.status === 'candidate') {
        signal.throwIfAborted()
        set('checking')
        await prompt(host, id, checkPrompt(result.edits), { model, signal })
        const [, check] = await reviewLane(host, ref, signal, publish)
        if (!check || check.state !== 'done') throw Error(check?.error || '复核已中断')
      }
      set('done')
    } catch (e) {
      set(signal.aborted ? 'cancelled' : 'failed', signal.aborted ? undefined : e instanceof Error ? e.message : String(e))
    } finally {
      jobs.delete(key)
    }
  }

  function load(turn: Turn) {
    const ref = records.getSnapshot()[turn.id]
    if (!ref || ref.sourceEnd !== turn.endSeq || state.getSnapshot()[turn.id] || jobs.has(turn.id) || restoring.has(turn.id)) return
    queue.set(turn.id, turn)
    drain()
  }

  function drain() {
    if (disposed) return
    for (const [id, turn] of queue) {
      if (restoring.size >= 2) break
      queue.delete(id)
      const ref = records.getSnapshot()[id]
      if (ref && !jobs.has(id)) restore(turn, ref)
    }
  }

  function restore(turn: Turn, ref: RecordRef) {
    const feed = new Feed(host, ref.id, history => {
      if (history.loading || jobs.has(turn.id)) return
      const [report, check] = history.turns
      const live = history.running
      const complete = report?.state === 'done' && (evaluate(turn.answer, report).status !== 'candidate' || check?.state === 'done')
      const phase = ref.phase === 'cancelled' ? 'cancelled' : complete && !live ? 'done' : live ? ref.phase : 'failed'
      const result = report && phase === 'done' ? evaluate(turn.answer, report, check) : undefined
      update(turn.id, { phase, ref, report, check, live, revised: result?.status === 'revised' ? result.text : undefined,
        error: history.error ??
        (phase === 'failed' ? '核实流程未完成，可查看 DSH 记录' : undefined) })
      if (!live) {
        feed.dispose()
        restoring.delete(turn.id)
        drain()
      }
    }, ref.cut, ref.cut + 1)
    restoring.set(turn.id, feed)
  }

  async function stop(key: string) {
    const running = state.getSnapshot()[key]
    jobs.get(key)?.abort()
    if (running?.live && running.ref) {
      try { await cancel(host, running.ref.id) }
      catch (error) { update(key, { ...running, phase: 'failed', live: false, error: String(error) }) }
    }
  }

  function toggle(value: boolean) {
    enabled.set(value)
    storage.save({ kind: 'audit', id: 'auto', value })
    if (!value) {
      awaiting.forEach(feed => feed.dispose())
      awaiting.clear()
    }
  }

  function dispose() {
    disposed = true
    for (const feed of awaiting) feed.dispose()
    for (const job of jobs.values()) job.abort()
    for (const feed of restoring.values()) feed.dispose()
    queue.clear()
    restoring.clear()
  }
  return { enabled, toggle, state, records, start, stop, watch, load, dispose }
}
