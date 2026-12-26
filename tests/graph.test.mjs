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
