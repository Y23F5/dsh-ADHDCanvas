import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluate } from '../src/core/review.ts'

const original = '历史窗口为 **16 帧**。\n\n其余段落。'
const evidence = { source: 'reference.txt', excerpt: '实验使用 8 帧。' }
const activity = [{ kind: 'tool', name: 'read', input: '{"file_path":"reference.txt"}', children: [],
  status: 'done', output: '<content>1: 实验使用 8 帧。</content>' }]
const done = data => ({ state: 'done', activity, answer: JSON.stringify(data) })
const edit = { before: '**16 帧**', after: '**8 帧**', reason: '实验记录', ...evidence }
const report = done({ verdict: 'changes', summary: '数字有出入', evidence: [], changes: [edit] })
const checks = [{ index: 1, pass: true, reason: '单位一致' }]
const pass = done({ verdict: 'pass', checks })

test('an edit requires a matching read, a unique replacement and a passing itemized check', () => {
  assert.equal(evaluate(original, report).status, 'candidate')
  assert.equal(evaluate(original, report, pass).text, '历史窗口为 **8 帧**。\n\n其余段落。')
  assert.equal(evaluate(original + original, report, pass).status, 'uncertain')
  for (const attempt of [undefined, { ...pass, state: 'running' }, done({ verdict: 'reject', checks }),
    done({ verdict: 'pass', checks: [] }), done({ verdict: 'pass', checks: [{ ...checks[0], pass: false }] })]) {
    assert.equal(evaluate(original, report, attempt).text, original)
  }
  for (const call of [{ ...activity[0], status: 'error' }, { ...activity[0], input: '{}' },
    { ...activity[0], output: '缺失' }, { ...activity[0], name: 'write' }]) {
    assert.equal(evaluate(original, { ...report, activity: [call] }, pass).text, original)
  }
})

test('supported material ends after one audit and malformed responses keep the original', () => {
  const supported = done({ verdict: 'supported', summary: '符合记录', evidence: [evidence], changes: [] })
  assert.equal(evaluate(original, supported).status, 'confirmed')
  assert.equal(evaluate(original, { ...supported, activity: [] }).status, 'uncertain')
  assert.equal(evaluate(original, { ...report, answer: 'bad json' }).text, original)
})
