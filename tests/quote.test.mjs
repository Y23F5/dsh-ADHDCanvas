import test from 'node:test'
import assert from 'node:assert/strict'
import { annotationText, pendingAnnotations } from '../src/core/annotation.ts'
import { anchorAt, correctionQuote, editMark, locator, locate, matchingMark, separateQuestion, withNotes, withQuote, withoutQuote } from '../src/core/quote.ts'

test('notes stay separate from the question, excerpt and review, and can be omitted independently', () => {
  const quote = anchorAt('原句', 0, 2)
  const notes = ['对照上一帧\n\n关注遮挡', '第二条']
  const text = '有什么区别？'
  const correction = correctionQuote([{ before: '六', after: '七' }])
  const prompt = withQuote(withNotes(correction + '\n\n' + text, notes), quote)
  assert.deepEqual(separateQuestion(prompt, quote), { text, correction, notes })
  assert.equal(withNotes(text, notes.slice(1)), '> 备注 · 第二条\n\n有什么区别？')
  assert.equal(withNotes(text, []), text)
  assert.deepEqual(separateQuestion(withNotes(text, notes)), { text, notes })
})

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

test('pending annotations use only the chosen session and retain the excerpt for unannotated file selections', () => {
  const items = pendingAnnotations('a/b', key => {
    assert.equal(key, 'dsh.annotation.pending.v1.a%2Fb')
    return JSON.stringify([{ id: 'q1', text: '帧', note: '哪一帧？' },
      { id: 'q2', sourcePath: 'demo.txt', text: 'x' }, null, { text: 'x' }])
  })
  assert.equal(annotationText(items[0], '帧'), '哪一帧？')
  assert.equal(annotationText(items[1]), '[demo.txt]\n「x」')
  assert.deepEqual(pendingAnnotations('other', () => 'malformed'), [])
})

test('read DSH numbered annotations separately from the actual user question', () => {
  const question = '先讲第一条。\n\n请举例。'
  const block = '我批注了以下 2 处内容：\n\n1. 历史\n   采样\n   批注：哪一帧？\n    再说说。\n\n2. 运动\n\n请用「Annotation 1」逐条回答。\n\n提问：\n'
  assert.deepEqual(separateQuestion(block + question), { text: question, annotations: [
    { text: '历史\n采样', note: '哪一帧？\n再说说。' }, { text: '运动', note: '' }] })
  const plain = '我批注了以下内容\n\n1. 请看原文'
  assert.deepEqual(separateQuestion(plain), { text: plain })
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
