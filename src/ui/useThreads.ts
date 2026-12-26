import { useEffect, useMemo, useRef, useState } from 'react'
import type { Host, SessionId } from '../dsh/contract.ts'
import { Feed, type History } from '../dsh/feed.ts'
import { historyPlan, type Link } from '../core/graph.ts'

// Keep an event connection for the reader, the root, and active replies. Read other lanes in small batches.
export function useThreads(host: Host, root: SessionId, links: Link[], focus: string, running: string[], saved?: Record<string, number>, through?: { session: SessionId; seq?: number }) {
  const [histories, update] = useState(new Map<string, History>())
  const feeds = useRef(new Map<string, Feed>())
  const lanes = useMemo(() => {
    const plan = historyPlan(links, saved, through)
    const entries = new Map<string, { cut?: number; seq?: number }>([[root, { seq: plan.get(root) }]])
    for (const link of links) entries.set(link.session, { cut: link.cut, seq: plan.get(link.session) })
    return entries
  }, [links, root, through, saved])
  useEffect(() => {
    const pool = feeds.current
    return () => {
      pool.forEach(feed => feed.dispose())
      pool.clear()
    }
  }, [root, host])
  useEffect(() => {
    const pool = feeds.current
    const live = new Set([root, focus, ...running])
    for (const [id, feed] of pool) {
      const state = histories.get(id)
      if (!lanes.has(id) || (state && !state.loading && !state.running && !live.has(id))) {
        feed.dispose()
        pool.delete(id)
      }
    }
    let available = 3 - [...pool.keys()].filter(id => !live.has(id)).length
    for (const [id, { cut, seq }] of lanes) {
      if (pool.has(id) || histories.get(id)?.error || (!live.has(id) && (histories.has(id) || available-- <= 0))) continue
      try {
        pool.set(id, new Feed(host, id as SessionId, next => {
          update(prev => new Map(prev).set(id, next))
        }, cut, seq))
      } catch (error) {
        update(prev => new Map(prev).set(id, { turns: [], loading: false, running: false, older: false, error: String(error) }))
      }
    }
  }, [host, lanes, histories, root, focus, running])
  return {
    histories,
    older: (id: string) => feeds.current.get(id)?.older(),
  }
}
