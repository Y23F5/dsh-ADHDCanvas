import test from 'node:test'
import assert from 'node:assert/strict'
import { destinations, detach, sameDestination } from '../src/core/extracts.ts'
import { layout } from '../src/core/graph.ts'

const anchor = (text, offset) => ({ text, offset, prefix: '', suffix: '' })
const a = anchor('疑问', 12), b = anchor('疑问', 30), c = anchor('另一处', 72)
const dest = (turn, anchor) => ({ turn, anchor })

test('the departure comes first, then other passages of that answer, then deeper questions', () => {
  const links = [
    ['article', 'old', a], ['first', 'article', a], ['second', 'article', b],
    ['third', 'article', c], ['repeat', 'article', a], ['detail', 'third', a],
    ['source', 'detail', b], ['unrelated', 'first', c],
  ].map(([session, from, quote]) => ({ session, from, quote }))
  const cards = layout('old', links, new Map(['old', ...links.map(l => l.session)].map(id => [id, [{ id }]])))
  const notes = [{ from: 'article', quote: b }, { from: 'article', quote: anchor('待问', 18) },
    { from: 'article' }, { from: 'unrelated', quote: c }, { from: 'old', quote: b }]
  const marks = { article: [{ ...a, note: '重复' }, { ...anchor('划线', 20), note: '仅保留定位' },
    { ...anchor('仅备注', 21), underline: false }], first: [c], source: [a] }
  assert.deepEqual(destinations(cards, 'source', notes, marks, 'article'), [
    dest('article', c), dest('article', a), dest('article', anchor('待问', 18)),
    dest('article', anchor('划线', 20)), dest('article', b), dest('third', a), dest('detail', b),
  ])
  assert.deepEqual(destinations(cards, 'source', [], {})[0], dest('detail', b))
  assert.deepEqual(destinations(cards, 'missing', notes, marks, 'article'), [])
  assert.deepEqual(destinations(cards, 'article', notes, marks, 'article'), [])
})

test('an unquoted continuation can return to an earlier quoted question without inventing an anchor', () => {
  const cards = layout('article', [{ from: 'article', session: 'branch', quote: a }],
    new Map([['article', [{ id: 'article' }]], ['branch', [{ id: 'answer' }, { id: 'source' }]]]))
  assert.deepEqual(destinations(cards, 'source', [], {}, 'article'), [dest('article', a)])
})

test('detaching one occurrence preserves the source, other targets, evidence and other extracts', () => {
  const target = dest('article', a)
  const rest = [dest('article', b), dest('another', a)]
  assert.ok(sameDestination(target, dest('article', { ...a, suffix: '新上下文' })))
  assert.ok(rest.every(t => !sameDestination(target, t)))
  const item = { id: 'shared', source: dest('source', c), question: '为什么', model: 'example',
    version: 'revised', targets: [target, ...rest], evidence: [{ turn: 'source', call: 'id', name: 'read' }] }
  const other = { ...item, id: 'other', targets: [target] }
  const list = [item, other]
  const result = detach(list, 'shared', dest('article', { ...a }))
  assert.deepEqual(result, [{ ...item, targets: rest }, other])
  assert.deepEqual(item.targets, [target, ...rest])
  assert.deepEqual(detach(result, 'shared', target), result)
  assert.deepEqual(detach(result, 'other', target), [result[0]])
})
