import assert from 'node:assert/strict'
import test from 'node:test'
import { registerReviewSessions } from '../src/dsh/reviewHost.ts'
import { reviewPath } from '../src/dsh/data.ts'

function harness(forkSession) {
  let route
  const ctx = {
    inject(keys, start) { start(ctx) },
    effect(start) { start() },
    connection: { fetch: { register(handler) { route = handler } } },
    sessionController: { forkSession },
  }
  registerReviewSessions(ctx)
  assert.equal(route.path, reviewPath)
  assert.deepEqual(route.methods, ['POST'])
  return data => route.fetch(new Request('http://localhost' + route.path, {
    method: 'POST', body: JSON.stringify(data),
  }))
}

test('a review inherits only the requested prefix and stays attached to its source as a side session', async () => {
  const post = harness(async (id, plan) => {
    assert.equal(id, 'source')
    const { cut, meta } = await plan({ header: { id } })
    assert.deepEqual(cut, { kind: 'exact', seq: 0 })
    assert.deepEqual(meta, { origin: 'side', parentSession: 'source' })
    return { sessionId: 'review' }
  })
  const response = await post({ sessionId: 'source', atSeq: 0 })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { sessionId: 'review' })
})

test('invalid cuts and caller-supplied fork metadata never reach the host', async () => {
  let calls = 0
  const post = harness(async () => { calls++ })
  for (const payload of [{}, { atSeq: -1 }, { atSeq: 1.5 }, { atSeq: 2, origin: 'subagent' },
    { atSeq: 2, parentSession: 'other' }]) {
    assert.equal((await post({ sessionId: 's', ...payload })).status, 400)
  }
  assert.equal(calls, 0)
})
