import test from 'node:test'
import assert from 'node:assert/strict'
import { anchorAt, correctionQuote, locate, separateQuestion, withQuote, withoutQuote } from '../src/core/quote.ts'

test('selection follows its surrounding sentence when a repeated phrase moves', () => {
  const text = '主线：历史。分支：历史！'
  const a = anchorAt(text, text.lastIndexOf('历史'), text.length - 1)
  assert.equal(locate('补充。' + text, a), a.offset + 3)
  assert.equal(locate('此处文字已变化', a), -1)
  const question = '这个词是什么意思？'
  const block = { ...a, text: '两行\n摘录' }
  assert.equal(withoutQuote(withQuote(question, block), block), question)
})

test('verified excerpts and selected text remain visible separately from the actual question', () => {
  const correction = correctionQuote([{ before: '16 帧', after: '8 帧' }, { before: 'x', after: 'y' }])
  const source = anchorAt('引用原话', 0, 4)
  const text = '那么下一步呢？'
  const prompt = withQuote(correction + '\n\n' + text, source)
  assert.deepEqual(separateQuestion(prompt, source), { text, correction })
  assert.deepEqual(separateQuestion('> 自己引用\n\n提问'), { text: '> 自己引用\n\n提问' })
})
