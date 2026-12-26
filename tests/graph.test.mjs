import test from 'node:test'
import assert from 'node:assert/strict'
import { layout, pathTo } from '../src/core/graph.ts'

const turns = (...ids) => ids.map(id => ({ id }))

test('nested forks keep their source while the main thread continues', () => {
  const links = [{ session: 'branch', from: 'a' }, { session: 'detail', from: 'x' }]
  const threads = new Map([
    ['main', turns('a', 'b', 'c')], ['branch', turns('x', 'y')], ['detail', turns('z')],
  ])
  const map = layout('main', links, threads)
  assert.deepEqual(map.get('a').children, ['b', 'x'])
  assert.deepEqual(pathTo(map, 'z').map(c => c.turn.id), ['a', 'x', 'z'])
  assert.equal(new Set([...map.values()].map(c => JSON.stringify(c.position))).size, 6)
  assert.equal(map.get('c').position.x, map.get('z').position.x)
})

test('regenerated versions keep the original downstream branches and previous question', () => {
  const map = layout('main', [
    { session: 'alt', from: 'b', version: true }, { session: 'v3', from: 'b2', version: true },
  ], new Map([['main', turns('a', 'b', 'c')], ['alt', turns('b2', 'd')], ['v3', turns('b3')]]))
  assert.deepEqual(map.get('b').versions, ['b', 'b2', 'b3'])
  assert.deepEqual(map.get('a').children, ['b', 'b2', 'b3'])
  assert.deepEqual(map.get('b').children, ['c'])
  assert.deepEqual(map.get('b2').children, ['d'])
})
