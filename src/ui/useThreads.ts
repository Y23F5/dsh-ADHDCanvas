import { useEffect, useMemo, useRef, useState } from 'react'
import type { Host, SessionId } from '../dsh/contract.ts'
import { Feed, type History } from '../dsh/feed.ts'
import type { Link } from '../core/graph.ts'

// Keep an event connection for the reader, the root, and active replies. Read other lanes in small batches.
export function useThreads(host: Host, root: SessionId, links: Link[], focus: string, running: string[], through?: { session: SessionId; seq?: number }) {
  const [histories, update] = useState(new Map<string, History>())
  const feeds = useRef(new Map<string, Feed>())
  const ids = useMemo(() => [root, ...links.map(l => l.session)], [links, root])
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
    const wanted = new Set(ids)
    for (const [id, feed] of pool) {
      const state = histories.get(id)
      if (!wanted.has(id) || (state && !state.loading && !state.running && !live.has(id))) {
        feed.dispose()
        pool.delete(id)
      }
    }
    let available = 3 - [...pool.keys()].filter(id => !live.has(id)).length
    for (const id of ids) {
      if (pool.has(id) || histories.get(id)?.error || (!live.has(id) && (histories.has(id) || available-- <= 0))) continue
      const cut = links.find(link => link.session === id)?.cut
      try {
        pool.set(id, new Feed(host, id as SessionId, next => {
          update(prev => new Map(prev).set(id, next))
        }, cut, through?.session === id ? through.seq : undefined))
      } catch (error) {
        update(prev => new Map(prev).set(id, { turns: [], loading: false, running: false, older: false, error: String(error) }))
      }
    }
  }, [host, ids, histories, root, links, focus, running, through])
  return {
    histories,
    older: (id: string) => feeds.current.get(id)?.older(),
  }
}
