import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { AuxiliaryModel } from '@deepseek-ai/dsh-auxiliary-model'
import { registerReviewSessions } from '../src/dsh/reviewHost.ts'
import { reviewPath } from '../src/dsh/data.ts'

const primary = { provider: 'chat', model: 'primary' }

function reviewScope() {
  return { tools: {
    getAll() { return ['read', 'web_fetch', 'grep', 'write', 'pwsh', 'run_code'].map(name => ({ name })) },
    restrict({ deny }) { assert.deepEqual(deny, ['write', 'pwsh']) },
    guard(check) {
      assert.equal(check({ name: 'read' }), undefined)
      assert.equal(check({ name: 'web_search' }), undefined)
      assert.ok(check({ name: 'write' }))
      assert.ok(check({ name: 'added_later' }))
    },
  } }
}

function harness(forkSession, services = {}) {
  let route
  const ctx = {
    inject(keys, start) { if (!keys.includes('auxiliaryModel')) start(ctx) },
    effect(start) { start() },
    connection: { fetch: { register(handler) { route = handler } } },
    sessionController: { forkSession },
    ...services,
  }
  registerReviewSessions(ctx)
  assert.equal(route.path, reviewPath)
  assert.deepEqual(route.methods, ['POST'])
  return data => route.fetch(new Request('http://localhost' + route.path, {
    method: 'POST', body: JSON.stringify({ primary, ...data }),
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

test('read-only is checked on the unpublished child, including hosts without a named preset', async () => {
  const modes = []
  const child = { append(event, payload) { modes.push([event, payload]) } }
  const presets = {
    names: [], resolve: () => ({ sandbox: 'read-only' }),
    set(session, value) { assert.equal(session, child); modes.push(value) },
  }
  let mode = 'read-only'
  const post = harness(async (id, plan) => {
    const { afterPresetMount } = await plan({ header: { id } })
    await afterPresetMount(reviewScope(), { session: child, model: { select(route) {
      assert.equal(route.model, primary.model)
    } } })
    return { sessionId: 'review' }
  }, {
    permissionPresets: presets, sandboxPolicy: { resolve: () => ({ mode }) },
    approval: { overrideOf: () => 'never' },
  })
  const data = { sessionId: 'source', atSeq: 2 }
  assert.equal((await post(data)).status, 200)
  assert.deepEqual(modes, [['sandbox/mode', { mode: 'read-only' }], ['approval/policy', { policy: 'never' }]])
  presets.names.push('read-only')
  assert.equal((await post(data)).status, 200)
  assert.equal(modes.at(-1), 'read-only')
  mode = 'workspace-write'
  assert.equal((await post(data)).status, 502)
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

test('DSH resolves a live task preference for the review Agent without changing chat defaults or streaming outside the Agent', async t => {
  const ctx = new Context()
  let route, preference = {}
  const selections = []
  const shared = { provider: 'other', model: 'shared' }
  const child = { session: {}, model: { select(value) { selections.push(value) } } }
  const services = {
    tools: {},
    llm: { async prepareCall(route, signal, configure) {
      signal.throwIfAborted()
      const controls = configure({}, { reasoning: { efforts: [{ id: 'high' }] } })
      return { config: { ...route, ...controls }, adapterDefaults: {} }
    } },
    sessionController: { async forkSession(id, plan) {
      const { afterPresetMount } = await plan({ header: { id } })
      await afterPresetMount(reviewScope(), child)
      return { sessionId: 'review' }
    } },
    permissionPresets: { names: ['read-only'], resolve: () => ({ sandbox: 'read-only' }), set() {} },
    sandboxPolicy: { resolve: () => ({ mode: 'read-only' }) }, approval: {},
    connection: { fetch: { register(handler) { route = handler; return () => {} } } },
  }
  for (const [name, service] of Object.entries(services)) ctx.provide(name, service)
  const models = ctx.plugin(AuxiliaryModel, { model: shared, reasoningEffort: 'high' })
  await models.await()
  const plugin = ctx.plugin({ name: 'adhdcanvas', inject: ['connection'], apply: registerReviewSessions })
  await plugin.await()
  t.after(async () => { await plugin.dispose(); await models.dispose() })
  const [task] = ctx.auxiliaryModel.list()
  assert.equal(task.settingsNs, 'auxiliary-model-adhdcanvas-review')
  const unregister = ctx.auxiliaryModel.registerPreference(task.id, () => preference)
  t.after(unregister)
  const run = () => route.fetch(new Request('http://localhost' + route.path, {
    method: 'POST', body: JSON.stringify({ sessionId: 's', atSeq: 2, primary }),
  }))
  assert.equal((await run()).status, 200)
  assert.equal(selections[0].model, primary.model)
  preference = { model: 'auxiliary' }
  assert.equal((await run()).status, 200)
  assert.deepEqual(selections[1], { ...shared, reasoningEffort: 'high' })
  preference = { model: { provider: 'custom', model: 'fixed' }, reasoningEffort: 'high' }
  assert.equal((await run()).status, 200)
  assert.deepEqual(selections[2], { ...preference.model, reasoningEffort: 'high' })
  preference.reasoningEffort = 'unsupported'
  assert.equal((await run()).status, 422)
  assert.equal(selections.length, 3)
})
