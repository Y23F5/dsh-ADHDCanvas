import test from 'node:test'
import assert from 'node:assert/strict'
import { answerLimit, prepareSuggestion, promptLimit, suggestionPath } from '../src/core/suggest.ts'
import { registerSuggestions } from '../src/dsh/suggestHost.ts'
import { suggest } from '../src/dsh/suggest.ts'

const data = {
  excerpt: '配置给了 5 秒。',
  path: [{ id: 's:8', question: '默认超时是多少？', answer: '看配置文件。' }],
  targets: [{ id: 'q1', text: '请求超时' }, { id: 'q2', text: '重试' }],
  tools: [
    { id: 's:9/c1', name: 'read', input: 'config.toml', output: 'timeout = 5\nretries = 2' },
    { id: 's:10/c2', name: 'read', input: 'timeout = 5', output: 'timeout = 30' },
  ],
}
const answer = { targets: ['q1'], evidence: [{ id: 's:9/c1', excerpt: 'timeout = 5' }], reason: '记录中有该配置。' }
const empty = { targets: [], evidence: [], reason: '材料不足。' }

test('only explicit fields are sent and suggestions are checked against the sent snapshot', () => {
  const input = structuredClone(data)
  input.path[0].reasoning = 'not for the prompt'
  input.tools[0].secret = 'not for the prompt'
  const { prompt, parse, truncated } = prepareSuggestion(input)
  assert.equal(truncated, false)
  assert.deepEqual(JSON.parse(prompt), { ...data, truncated: false })
  input.tools[0].output = 'changed'
  assert.deepEqual(parse(JSON.stringify(answer)), answer)
  assert.deepEqual(parse('```json\n' + JSON.stringify(empty) + '\n```'), empty)
})

test('reject malformed, fabricated, misattributed or ambiguous suggestions as a whole', () => {
  const { parse } = prepareSuggestion(data)
  for (const raw of ['', 'not json', 'null', '{}', ' '.repeat(answerLimit + 1), JSON.stringify(answer) + ' trailing']) {
    assert.throws(() => parse(raw))
  }
  for (const change of [
    { targets: ['q3'] }, { targets: ['q1', 'q1'] }, { targets: 'q1' }, { reason: '' },
    { evidence: [null] }, { evidence: [...answer.evidence, ...answer.evidence] },
    { evidence: [...answer.evidence, { id: 'unknown', excerpt: 'timeout = 5' }] },
    { evidence: [{ id: 's:10/c2', excerpt: 'timeout = 5' }] },
    { evidence: [{ id: 's:9/c1', excerpt: 'timeout  = 5' }] },
    { evidence: [{ id: 's:9/c1', excerpt: ' ' }] },
  ]) assert.throws(() => parse(JSON.stringify({ ...answer, ...change })))
  const duplicate = prepareSuggestion({ ...data, tools: [...data.tools, data.tools[0]] })
  assert.equal(duplicate.truncated, true)
  assert.throws(() => duplicate.parse(JSON.stringify(answer)))
})

test('bounded material keeps the departure and recent questions, and never cites clipped or repeated text', () => {
  const chunk = '\n🦉'.repeat(2000)
  const path = Array.from({ length: 20 }, (_, i) => ({ id: 's:' + i, question: chunk, answer: chunk }))
  const tools = Array.from({ length: 20 }, (_, i) => ({ ...data.tools[0], id: 'call:' + i, output: chunk }))
  tools.push({ ...data.tools[0], output: 'timeout = 5' + chunk + 'timeout = 5 omitted' })
  const prepared = prepareSuggestion({ ...data, excerpt: 'a'.repeat(1999) + '🦉', path, tools })
  assert.equal(prepared.truncated, true)
  assert.ok(prepared.prompt.length <= promptLimit)
  assert.ok(prepared.prompt.isWellFormed())
  assert.ok(prepared.excerpt.isWellFormed())
  assert.equal(prepared.path[0].id, 's:0')
  assert.equal(prepared.path.at(-1).id, 's:19')
  assert.throws(() => prepared.parse(JSON.stringify(answer)), /多次/)
  for (const entry of [{ id: 'call:0', excerpt: chunk.slice(0, 3) }, { id: 's:9/c1', excerpt: 'omitted' }]) {
    assert.throws(() => prepared.parse(JSON.stringify({ ...answer, evidence: [entry] })))
  }
})

// Exercise the real route and client against an in-memory stream. No DSH
// process, session mutation, workspace access or network is involved.
function harness(t, stream) {
  let route, dispose
  const context = {
    inject(keys, start) { assert.deepEqual(keys, ['llm']); start(context) },
    effect(start) { dispose = start() },
    connection: { fetch: { register(handler) { route = handler; return async () => {} } } },
    llm: { stream },
  }
  registerSuggestions(context)
  t.after(() => dispose())
  assert.equal(route.path, suggestionPath)
  const baseURI = 'https://example.invalid/desktop/'
  const globals = { document: { baseURI }, __DSH_TRANSPORT__: { fetch: (url, init) => {
    assert.equal(url, baseURI + suggestionPath.slice(1))
    return route.fetch(new Request(url, init))
  } } }
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  const current = { provider: 'fixture', model: 'model', reasoningEffort: 'test-effort' }
  const host = {
    sessions: { using: (source, options, action) => action({ ready: Promise.resolve() }) },
    modelDirectories: { directoryFor(id) { assert.equal(id, 'session'); return { load: async () => ({ current }) } } },
  }
  return (signal = new AbortController().signal) => suggest(host, 'session', prepareSuggestion(data), signal)
}

test('one isolated model request with no tools, agent prompt, appended session or hidden reasoning', async t => {
  let calls = 0
  const run = harness(t, async function* (request) {
    calls++
    assert.equal(request.model, 'model')
    assert.equal(request.provider, 'fixture')
    assert.equal(request.reasoningEffort, 'test-effort')
    assert.equal(request.tools, undefined)
    assert.equal(request.sessionId, undefined)
    assert.equal(request.messages.length, 1)
    assert.deepEqual(JSON.parse(request.messages[0].content[0].text), { ...data, truncated: false })
    yield { type: 'reasoning-delta', index: 0, text: 'hidden' }
    yield { type: 'text-delta', index: 1, text: '{"targets":' }
    yield { type: 'block-end', index: 1, block: { type: 'text', text: JSON.stringify(answer) } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })
  assert.deepEqual(await run(), answer)
  assert.equal(calls, 1)
})

test('reject interrupted and length-limited streams even if the partial JSON parses', async t => {
  let finish
  const run = harness(t, async function* () {
    yield { type: 'text-delta', index: 0, text: JSON.stringify(empty) }
    if (finish) yield { type: 'finish', reason: { kind: finish } }
  })
  await assert.rejects(run(), /完整建议/)
  finish = 'max-tokens'
  await assert.rejects(run(), /超出限制/)
  finish = 'tool-calls'
  await assert.rejects(run(), /完整建议/)
  finish = 'stop'
  assert.deepEqual(await run(), empty)
})

test('cancelling interrupts the model signal and discards late output', async t => {
  const controller = new AbortController()
  let calls = 0, ended = false
  const run = harness(t, async function* ({ signal }) {
    calls++
    try {
      controller.abort()
      assert.equal(signal.aborted, true)
      yield { type: 'text-delta', index: 0, text: JSON.stringify(answer) }
    } finally { ended = true }
  })
  await assert.rejects(run(controller.signal), { name: 'AbortError' })
  await assert.rejects(run(controller.signal), { name: 'AbortError' })
  assert.equal(calls, 1)
  assert.equal(ended, true)
})
