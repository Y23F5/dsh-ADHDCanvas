import test from 'node:test'
import assert from 'node:assert/strict'
import { splitResponse } from '../src/dsh/activities.ts'

test('partial tool input, result and nested failure keep one position outside the answer', () => {
  const blocks = [{ kind: 'reasoning', text: 'thought' }, { kind: 'text', text: 'progress' },
    { kind: 'tool-call', callId: 'c', argsRaw: '{"file":', name: 'read' }]
  const rows = [{ kind: 'assistant-step', data: { step: 1, blocks } }]
  assert.equal(splitResponse(rows, false).activity.at(-1).input, '{"file":')
  rows.push({ kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'read', callId: 'c',
    time: 400, callTime: 300, call: { argsRaw: '{"file":"a"}' }, content: [{ type: 'text', text: 'body' }],
    subCalls: [{ kind: 'tool-result', callId: 'sub', name: 'glob', isError: true, error: { code: 'denied' },
      call: { argsRaw: '{}' }, content: [], subCalls: [] }] } } })
  rows.push({ kind: 'model-retry', data: { attempts: [{ retryId: 'a', retry: 1, failure: { message: 'timeout' } }] } })
  rows.push({ kind: 'assistant-step', data: { step: 2, blocks: [{ kind: 'text', text: 'answer' }] } })
  const out = splitResponse(rows, true)
  assert.equal(out.answer, 'answer')
  assert.deepEqual(out.activity.map(a => a.kind), ['thought', 'progress', 'tool', 'retry'])
  const call = out.activity[2]
  assert.equal(call.output, 'body')
  assert.equal(call.input, '{"file":"a"}')
  assert.equal(call.end - call.start, 100)
  assert.equal(call.children[0].error, 'denied')
})

test('cut before inbox admission, including edited prompts', async () => {
  const { replayCut } = await import('../src/dsh/project.ts')
  const entries = ['turn/end', 'model/selection', 'agent/inbox/spliced', 'agent/inbox/spliced', 'turn/start']
    .map((type, seq) => ({ event: { type, seq, data: { inserted: [{}] } } }))
  assert.equal(replayCut(entries, 4), 1)
  assert.equal(replayCut(entries.slice(4), 4), undefined)
  assert.equal(replayCut([{ event: { type: 'agent/inbox/spliced', seq: 0, data: { inserted: [{}] } } }], 1), -1)
})

test('a new turn keeps its own model and reuses completed cards while streaming', async () => {
  const { projector } = await import('../src/dsh/project.ts')
  const project = projector('s')
  const turns = new Map([1, 2].map(n => [n, { turn: n, start: { seq: n * 10 },
    end: n === 1 ? { seq: 19, data: { reason: { kind: 'completed' } } } : undefined }]))
  const nodes = new Map([1, 2].map(n => [n, { kind: 'user', data: { content: [{ type: 'text', text: String(n) }] } }]))
  const snapshot = { timeline: { turnOrder: [1, 2], turns }, locations: { getTurn: n => [n] }, nodes }
  const entries = [{ event: { seq: 11, type: 'request/context', data: { model: 'A' } } }]
  const first = project(snapshot, { entries })
  assert.equal(first[0].model, 'A')
  assert.equal(first[1].model, undefined)
  entries.push({ event: { seq: 21, type: 'request/header', data: { header: { config: { model: 'B' } } } } })
  nodes.set(2, { ...nodes.get(2) })
  const second = project(snapshot, { entries })
  assert.equal(second[1].model, 'B')
  assert.equal(first[0], second[0])
  turns.set(3, { turn: 3, start: { seq: 30 } })
  snapshot.timeline.turnOrder.push(3)
  nodes.set(3, { ...nodes.get(2) })
  assert.equal(project(snapshot, { entries })[2].model, undefined)
  entries.push({ event: { seq: 34, type: 'assistant/message' } })
  nodes.set(3, { ...nodes.get(3) })
  assert.equal(project(snapshot, { entries })[2].model, 'B')
})
