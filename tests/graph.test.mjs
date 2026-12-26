import test from 'node:test'
import assert from 'node:assert/strict'
import { canFollow, draftReply, draftSize, historyPlan, layout, pathTo, placeNotes, projectMap } from '../src/core/graph.ts'

const turns = (...ids) => ids.map(id => ({ id }))

test('the first reply continues the source session, the second forks, and the excerpt follows the right turn', () => {
  const from = 'main:5'
  const main = turns('main:4', from)
  const links = [{ session: 'v2', from, version: true }]
  const threads = new Map([['main', main]])
  assert.ok(canFollow(layout('main', links, threads).get(from), links))
  assert.equal(draftReply(main, from, 'main'), undefined)
  const quote = { text: '原句', offset: 0, prefix: '', suffix: '' }
  main.push({ id: 'main:6', question: '> 原句\n\n解释一下' })
  const map = layout('main', links, threads, { [from]: quote })
  assert.equal(draftReply(main, from, 'main').id, 'main:6')
  assert.equal(map.get('main:6').quote, quote)
  assert.equal(map.get('main:6').branch, false)
  assert.equal(canFollow(map.get(from), links), false)
  assert.equal(draftReply(turns('other:6'), from, 'other').id, 'other:6')
  assert.ok(canFollow(map.get('main:6'), links))
})

test('nested forks keep their source while the main thread continues', () => {
  const links = [{ session: 'branch', from: 'a' }, { session: 'detail', from: 'x' }]
  const threads = new Map([
    ['main', turns('a', 'b', 'c')], ['branch', turns('x', 'y')], ['detail', turns('z')],
  ])
  const map = layout('main', links, threads)
  assert.deepEqual(map.get('a').children, ['b', 'x'])
  assert.deepEqual(pathTo(map, 'z').map(c => c.turn.id), ['a', 'x', 'z'])
  const visible = projectMap(map, 'a', [], false)
  assert.equal(new Set(visible.map(c => JSON.stringify(c.position))).size, 6)
  assert.equal(visible.find(c => c.turn.id === 'c').position.x, visible.find(c => c.turn.id === 'z').position.x)
  const folded = projectMap(map, 'x', ['x'], false)
  assert.equal(folded.length, 4)
  assert.equal(folded.find(c => c.turn.id === 'x').hiddenCount, 2)
  assert.deepEqual(projectMap(map, 'z', ['x'], true).map(c => c.turn.id), ['a', 'x', 'z'])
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

test('expanded cards reserve a full column and lane for their measured bounds', () => {
  const cards = layout('main', [{ session: 'fork', from: 'a' }],
    new Map([['main', turns('a', 'b')], ['fork', turns('c')]]))
  const [a, b, c] = projectMap(cards, 'a', [], false, { a: { width: 512, height: 420 } })
  assert.ok(b.position.x > a.position.x + a.size.width)
  assert.ok(c.position.y > b.position.y + b.size.height)
})

test('history starts at the earliest source, fork, saved turn or quote on each lane', () => {
  const plan = historyPlan([
    { session: 'fork', from: 'main:3', sourceSeq: 82, cut: 107 },
    { session: 'v2', from: 'fork:5', sourceSeq: 262, cut: 259, version: true },
  ], { main: 500, fork: 155 }, { session: 'main', seq: 18 })
  assert.deepEqual([...plan], [['main', 18], ['fork', 108], ['v2', 260]])
})

test('notes sit beside the source, yield to adjacent cards and keep manual placement', () => {
  const cards = [{ id: 's', width: 420, height: 360, position: { x: 0, y: 0 } },
    { id: 'branch', position: { x: 490, y: 0 }, width: 300, height: 300 }]
  const manual = { y: 320, x: 500 }
  const notes = placeNotes(cards, [{ id: 'a', from: 's' }, { id: 'b', from: 's' }], { b: manual })
  assert.equal(notes.get('a').x, 490)
  assert.ok(notes.get('a').y > 520)
  assert.equal(notes.get('b'), manual)
})

test('branch editors clear adjacent notes and other drafts at their actual size', () => {
  const cards = [{ id: 's', width: 408, height: 404, position: { x: 0, y: 0 } },
    { id: 'note', width: 290, height: 200, position: { x: 820, y: 0 } }]
  const editors = placeNotes(cards, [{ id: 'one', from: 's' }, { id: 'two', from: 's' }], {}, draftSize)
  assert.equal(editors.get('one').x, 478)
  assert.ok(editors.get('one').y > 200)
  assert.ok(editors.get('two').y > editors.get('one').y + draftSize.height)
})
