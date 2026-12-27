import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../src/host.ts'

test('the DSH record route serializes conflicting saves and accepts a retried write', async () => {
  const entries = new Map()
  let route
  await apply({
    storageDomain: { open: async () => ({ table: () => ({
      entries: () => entries.entries(), get: key => entries.get(key),
      put: async (key, value) => entries.set(key, value),
    }) }) },
    effect: start => start(),
    connection: { fetch: { register: handler => { route = handler } } },
  })
  const post = data => route.fetch(new Request('http://localhost' + route.path, {
    method: 'POST', body: JSON.stringify(data),
  }))
  const change = { entry: { kind: 'board', id: 's1', value: { positions: {} } }, base: null, revision: crypto.randomUUID() }
  const responses = await Promise.all([post(change), post({ ...change, revision: crypto.randomUUID() }), post(change)])
  assert.deepEqual(responses.map(r => r.status), [204, 409, 204])
  assert.equal((await post({ ...change, entry: { ...change.entry, value: { answer: 'body' } } })).status, 400)
  const mark = { text: '历史', offset: 0, prefix: '', suffix: '', note: '上帧', underline: false }
  const saved = { entry: { kind: 'marks', id: 's1:1', value: [mark] }, revision: crypto.randomUUID() }
  assert.equal((await post({ ...saved, base: null })).status, 204)
  const place = {turn:'s1:1', anchor:{text:'句子',prefix:'',suffix:'',offset:0}}
  const item = {id:'one',source:{...place,turn:'s1:2'},targets:[place],question:'原因',version:'original',
    evidence:[{turn:'s1:2',call:'abc',name:'read',excerpt:'一段返回'}]}
  const linked = {entry:{...change.entry, value:{positions:{},extracts:[item]}},revision:crypto.randomUUID()}
  assert.equal((await post({...linked,base:change.revision})).status,204)
  const snapshot = await route.fetch(new Request('http://localhost' + route.path))
  assert.deepEqual(await snapshot.json(), [linked, saved])
})
