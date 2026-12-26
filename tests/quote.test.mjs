import test from 'node:test'
import assert from 'node:assert/strict'
import { anchorAt, correctionQuote, editMark, locator, locate, matchingMark, separateQuestion, withQuote, withoutQuote } from '../src/core/quote.ts'

test('unmarking keeps a note, including when the source has shifted or repeats', () => {
  const text = '一帧。另一帧。'
  const a = anchorAt(text, 5, 6)
  const marks = editMark([a], a, { note: ' 这里指上一帧 ' })
  const moved = '新增' + text
  assert.equal(matchingMark(marks, anchorAt(moved, 3, 4), moved), undefined)
  const match = matchingMark(marks, anchorAt(moved, 7, 8), moved)
  assert.deepEqual(locator(match), a)
  const kept = editMark(marks, match, { underline: false })
  assert.equal(kept[0].note, '这里指上一帧')
  assert.deepEqual(editMark(kept, match, { note: '' }), [])
  assert.deepEqual(editMark([a], a, { underline: false }), [])
})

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
