import test from 'node:test'
import assert from 'node:assert/strict'
import { estimate, references, move } from '../src/core/materials.ts'
import { withNotes, separateQuestion } from '../src/core/quote.ts'
test('only ordered excerpts enter the prompt and remain separate from the question', () => {
  const items = [{title:'1',text:'原句',full:'excluded'},{title:'2',text:'选文'}]
  const edited = move(items,1,-1)
  assert.equal(items[0].title,'1')
  const text = withNotes('比较',references(edited))
  assert(!text.includes('excluded'))
  assert.equal(separateQuestion(text).text,'比较')
  assert.match(separateQuestion(text).notes[0],/选文/)
  assert(estimate(edited) > estimate(edited.slice(1)))
})
