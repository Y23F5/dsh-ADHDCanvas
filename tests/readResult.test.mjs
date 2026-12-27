import assert from 'node:assert/strict'
import test from 'node:test'
import { readResult } from '../src/core/readResult.ts'

const path = 'D:\\sample\\formula.txt'
const wrap = body => `<path>${path}</path>\n<type>file</type>\n<content>\n${body}\n</content>`

test('read preserves indentation, blank lines and literal markup inside the file', () => {
  const body = '1: 64/8/8 = 1\n2: \n3: \t  <path>x</path><i></content></i>  \n\n(End of file - total 3 lines)'
  assert.deepEqual(readResult('read', wrap(body).replaceAll('\n', '\r\n')), {
    path, truncated: false, lines: [
      { number: 1, text: '64/8/8 = 1' }, { number: 2, text: '' },
      { number: 3, text: '\t  <path>x</path><i></content></i>  ' },
    ],
  })
  assert.deepEqual(readResult('read', wrap('(End of file - total 0 lines)')), { path, lines: [], truncated: false })
})

test('offset, byte cap and per-line truncation preserve the original line numbers', () => {
  for (const footer of ['(Showing lines 5-5 of 9. Use offset=6 to continue.)',
    '(Output capped. Showing lines 5-5. Use offset=6 to continue.)', '(End of file - total 5 lines)']) {
    assert.deepEqual(readResult('read', wrap('5: abc\n\n' + footer)), { path, lines: [{ number: 5, text: 'abc' }], truncated: true })
  }
  assert.equal(readResult('read', wrap('1: abc... (line truncated to 3 chars)\n\n(End of file - total 1 lines)')).truncated, true)
})

test('other tools and incomplete or inconsistent read output fall back to raw text', () => {
  const file = wrap('1: a\n2: b\n\n(End of file - total 2 lines)')
  assert.equal(readResult('write', file), undefined)
  for (const bad of [file.slice(0, -1), file.replace('2: b', '3: b'), file.replace('type>file', 'type>directory'), wrap('body')])
    assert.equal(readResult('read', bad), undefined)
})
