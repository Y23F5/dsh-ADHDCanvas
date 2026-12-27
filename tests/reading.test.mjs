import test from 'node:test'
import assert from 'node:assert/strict'
import { chatAnchors, sourceSession } from '../src/core/chatMargin.ts'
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

test('chat marks and inline and forked questions share the exact source occurrence', () => {
  const from='one:1', quote=anchor(41)
  const fork={session:'two',root:'one',from,quote,cut:12}
  const version={...fork,session:'three',from:'two:2',version:true,cut:18}
  const links=[fork,version]
  const prefs={quotes:{[from]:quote},notes:[{from,quote:anchor(6)}]}
  const index=chatAnchors('one',links,prefs,{[from]:[{...quote,note:'注'}], 'other:1':[quote]})
  assert.deepEqual([...index.keys()],[from])
  const [asked,waiting]=index.get(from)
  assert.equal(asked.mark.note,'注')
  assert.equal(asked.continuation,true)
  assert.deepEqual(asked.forks,[fork])
  assert.equal(waiting.waiting.length,1)
  assert.equal(sourceSession('three',12,links),'one')
  assert.equal(sourceSession('three',17,links),'two')
  assert.equal(sourceSession('three',19,links),'three')
})
