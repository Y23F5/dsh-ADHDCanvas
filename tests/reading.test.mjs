import test from 'node:test'
import assert from 'node:assert/strict'
import { passages, articleFor } from '../src/core/reading.ts'
const anchor = offset => ({text:'同一句话', prefix:'',suffix:'',offset})
test('passages follow original offsets, keep repeated text distinct and isolate deeper questions', () => {
  const make = (id,parent,offset,children=[]) => [id,{turn:{id},parent,quote:offset==null?undefined:anchor(offset),children}]
  const cards = new Map([make('doc',null,null,['later','early','other','plain']),make('early','doc',3,['deep']),
    make('later','doc',54), make('other','doc',3),make('plain','doc'),make('deep','early',0)])
  const notes = [{from:'doc',quote:anchor(3)},{from:'deep',quote:anchor(3)}]
  const groups = passages(cards.get('doc'), cards, notes)
  assert.deepEqual(groups.map(g=>g.children),[['early','other'],['later'],['plain']])
  assert.equal(groups[0].waiting.length,1)
  assert.equal(articleFor(cards,cards.get('deep')).turn.id,'doc')
  assert.equal(articleFor(cards,cards.get('plain')).turn.id,'plain')
})
