import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { canvasPath, keyOf, type Change, type Entry, type Preferences, type RecordRef, type Snapshot } from './data.ts'
import type { Link } from '../core/graph.ts'
import type { Anchor } from '../core/quote.ts'
import type { TurnId } from '../core/turn.ts'

type Status = { ready: boolean; error?: string; conflict?: boolean }
type Carrier = { __DSH_TRANSPORT__?: { fetch?: (url: string, init: RequestInit) => Promise<Response> } }

function request(init: RequestInit) {
  const carrier = (globalThis as Carrier).__DSH_TRANSPORT__?.fetch ?? ((url, options) => fetch(url, options))
  return carrier(new URL(canvasPath.slice(1), document.baseURI).href, init)
}

export function createStorage() {
  const status = createSnapshotStore<Status>({ ready: false })
  const links = createSnapshotStore<Link[]>([])
  const marks = createSnapshotStore<Record<TurnId, Anchor[]>>({})
  const records = createSnapshotStore<Record<TurnId, RecordRef>>({})
  const enabled = createSnapshotStore(false)
  const boards = new Map<string, SnapshotStore<Preferences>>()
  const saved = new Map<string, Preferences>()
  const revisions = new Map<string, string>()
  const queued = new Map<string, Entry>()
  const sending = new Map<string, Change>()
  const failed = new Map<string, 'conflict' | 'offline'>()
  const controller = new AbortController()

  async function load() {
    status.set({ ready: false })
    try {
      const response = await request({ method: 'GET', cache: 'no-store', signal: controller.signal })
      if (!response.ok) throw Error('读取画布记录失败 · DSH ' + response.status)
      const items: Snapshot[] = await response.json()
      const lanes: Link[] = []
      const highlights: Record<string, Anchor[]> = {}
      const reviews: Record<string, RecordRef> = {}
      for (const { revision, entry } of items) {
        revisions.set(keyOf(entry), revision)
        switch (entry.kind) {
          case 'link': lanes.push(entry.value); break
          case 'marks': if (entry.value.length) highlights[entry.id] = entry.value; break
          case 'review': reviews[entry.id] = entry.value; break
          case 'audit': enabled.set(entry.value); break
          case 'board': saved.set(entry.id, entry.value); break
        }
      }
      links.set(lanes.sort((a, b) => a.created - b.created))
      marks.set(highlights)
      records.set(reviews)
      status.set({ ready: true })
    } catch (error) {
      if (!controller.signal.aborted) status.set({ ready: false, error: String(error) })
    }
  }

  function publishErrors() {
    const conflict = [...failed.values()].includes('conflict')
    const error = conflict ? '另一个窗口已更新画布。此页修改保留在本页，重新打开后读取 DSH 的版本。'
      : failed.size ? '画布修改尚未写入 DSH' : undefined
    if (status.getSnapshot().error !== error) status.set({ ready: true, error, conflict })
  }

  // One writer per record. Edits arriving while a write is in flight collapse to its latest successor.
  async function write(key: string, change: Change) {
    sending.set(key, change)
    try {
      const body = JSON.stringify(change)
      const response = await request({
        method: 'POST', headers: { 'content-type': 'application/json' }, body,
        keepalive: body.length < 12000,
      })
      if (!response.ok) failed.set(key, response.status === 409 ? 'conflict' : 'offline')
      else {
        revisions.set(key, change.revision)
        sending.delete(key)
        failed.delete(key)
        const next = queued.get(key)
        if (next) { queued.delete(key); save(next) }
      }
    } catch { failed.set(key, 'offline') }
    publishErrors()
  }

  function save(entry: Entry) {
    const key = keyOf(entry)
    if (sending.has(key)) queued.set(key, entry)
    else void write(key, { base: revisions.get(key) ?? null, revision: crypto.randomUUID(), entry })
  }

  function retry() {
    if (!status.getSnapshot().ready) return void load()
    for (const [key, reason] of failed) if (reason === 'offline') {
      failed.delete(key)
      void write(key, sending.get(key)!)
    }
  }

  function board(id: string) {
    let store = boards.get(id)
    if (store) return store
    const current = createSnapshotStore<Preferences>(saved.get(id) ?? { positions: {} })
    current.subscribe(() => save({ kind: 'board', id, value: current.getSnapshot() }))
    boards.set(id, current)
    saved.delete(id)
    return current
  }

  function start() {
    void load()
    return () => controller.abort()
  }

  return { status, start, retry, save, board, links, marks, records, enabled }
}

export type Storage = ReturnType<typeof createStorage>
