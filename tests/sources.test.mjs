import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// DSH supplies Immer at runtime. The standalone store uses it only for update().
const hook = registerHooks({
  resolve(name, context, next) {
    if (name === 'immer' && context.parentURL?.includes('/dsh-client-store/')) {
      return { shortCircuit: true, url: 'data:text/javascript,export function produce(){throw Error("unexpected update")}' }
    }
    return next(name, context)
  },
})
const { createSources } = await import('../src/dsh/integration.ts')
hook.deregister()

const view = (component, session) => renderToStaticMarkup(createElement(component, { session, turn: 1 }))

test('practice and paper sources share the same turn, with independent selection, parsing and cleanup', () => {
  const { register, provider, registry } = createSources()
  const calls = []
  const practice = register({
    View: ({ session }) => session === 'shared' ? 'code' : null,
    Selection: () => 'run',
    splitQuestion: text => text.startsWith('Code') ? { text: 'code', attachment: text } : undefined,
    fork: (at, target) => calls.push(['practice', at.session, target]),
  })
  const original = provider.getSnapshot()
  const paper = register({
    key: 'paper', matches: at => at.session === 'shared',
    View: () => 'paper',
    Selection: () => 'pin',
    splitQuestion: text => text.startsWith('PDF') ? { text: 'paper', attachment: text } : undefined,
    fork: (at, target) => calls.push(['paper', at.session, target]),
  })
  const both = provider.getSnapshot()
  assert.equal(both.View, original.View)
  assert.equal(both.Selection, original.Selection)
  assert.equal(view(both.View, 'shared'), 'codepaper')
  assert.equal(view(both.Selection, 'shared'), 'runpin')
  assert.equal(view(both.Selection, 'other'), 'run')
  assert.equal(both.splitQuestion('Code example').text, 'code')
  assert.equal(both.splitQuestion('PDF excerpt').text, 'paper')
  assert.equal(both.splitQuestion('ordinary question'), undefined)
  both.fork({ session: 'shared', turn: 1 }, 'branch')
  both.fork({ session: 'other', turn: 2 }, 'child')
  assert.deepEqual(calls, [
    ['practice', 'shared', 'branch'], ['paper', 'shared', 'branch'], ['practice', 'other', 'child'],
  ])
  practice()
  assert.equal(view(provider.getSnapshot().View, 'shared'), 'paper')
  paper()
  assert.equal(provider.getSnapshot(), undefined)
  assert.deepEqual(registry.getSnapshot(), [])
})

test('late cleanup from a replaced material adapter keeps the new registration and sibling active', () => {
  const { register, provider, registry } = createSources()
  register({ View: () => 'practice' })
  const old = register({ key: 'paper', materials: {} })
  const adapter = { locate() {} }
  const remove = register({ key: 'paper', materials: adapter })
  const next = registry.getSnapshot()
  old()
  assert.equal(registry.getSnapshot(), next)
  assert.equal(next.length, 2)
  assert.equal(next[1].materials, adapter)
  assert.equal(provider.getSnapshot().Selection, undefined)
  assert.equal(view(provider.getSnapshot().View, 'unlinked'), 'practice')
  remove()
  remove()
  assert.equal(registry.getSnapshot().length, 1)
  assert.equal(view(provider.getSnapshot().View, 'unlinked'), 'practice')
})
