// node --test plan/status.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const m = require('./model.js')
const { notices, stepItem, summarize, KINDS } = require('./status.js')

const T0 = Date.parse('2026-10-14T05:00:00Z')
const at = s => new Date(T0 + s * 1000).toISOString()
let seq = 0
const prompt = (s, text) => ({ type: 'user', timestamp: at(s), origin: { kind: 'human' }, message: { role: 'user', content: [{ type: 'text', text }] } })
const reply = (s, content = [], extra = {}) => ({
  type: 'assistant',
  timestamp: at(s),
  message: { id: `msg_${++seq}`, model: 'claude-opus-5-5', stop_reason: extra.stop ?? 'tool_use', usage: { input_tokens: 1, output_tokens: 10 }, content },
})
const use = (id, name, input) => ({ type: 'tool_use', id, name, input })
const result = (s, id, text, extra = {}) => ({ type: 'user', timestamp: at(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: extra.is_error }] }, toolUseResult: extra.tur ?? {} })
const LOOKUP = { skill: () => ({ key: 'user', label: 'u', kind: 'user' }), agent: () => ({ key: 'project', label: 'p', kind: 'project' }), hook: () => ({ key: 'h', label: 'h', kind: 'hooks' }), mcp: s => ({ key: s, label: s, kind: 'mcp' }) }

const PLAN = 'B:\\repo\\PLAN.md'
const plan = '# Plan\n- [ ] **Parse.** read it\n- [ ] **Draw.** show it'
const main = [
  prompt(0, 'build the tab'),
  reply(1, [use('w', 'Write', { file_path: PLAN, content: plan })]),
  result(1.5, 'w', 'ok'),
  reply(2, [use('a1', 'Agent', { subagent_type: 'Explore', description: 'Find callers', run_in_background: true })]),
  result(2.5, 'a1', 'Async agent launched', { tur: { status: 'async_launched', agentId: 'bg1' } }),
  reply(3, [use('a2', 'Agent', { subagent_type: 'general-purpose', description: 'Check build' })]),
  result(12, 'a2', 'the agent crashed', { is_error: true }),
  reply(15, [use('e', 'Edit', { file_path: PLAN, old_string: '- [ ] **Parse.**', new_string: '- [x] **Parse.**' })]),
  result(15.5, 'e', 'ok'),
  reply(20, [{ type: 'text', text: 'Parsing is done; drawing is next.' }], { stop: 'end_turn' }),
]
const subs = [
  { id: 'bg1', meta: { agentType: 'Explore', description: 'Find callers', toolUseId: 'a1' }, records: [reply(4, [use('g', 'Grep', { pattern: 'x' })]), reply(10, [use('h', 'SubagentHandback', {})])] },
  { id: 'fg2', meta: { agentType: 'general-purpose', description: 'Check build', toolUseId: 'a2' }, records: [reply(5, [use('r', 'Read', { file_path: 'x' })])] },
]

// The session as it stood at second s: what was written by then, read by then.
function snapshot(s) {
  const upTo = rs => rs.filter(r => Date.parse(r.timestamp) <= T0 + s * 1000)
  const subagents = subs.map(x => {
    const records = upTo(x.records)
    return { id: x.id, meta: x.meta, records: records.map(m.slim).filter(Boolean), mtime: records.length ? Date.parse(records[records.length - 1].timestamp) : 0 }
  }).filter(x => x.records.length)
  const disk = s >= 15 ? plan.replace('- [ ] **Parse.**', '- [x] **Parse.**') : plan
  return m.buildModel({ now: T0 + s * 1000, sessionId: 's1', main: upTo(main).map(m.slim).filter(Boolean), subagents, planTexts: s >= 1 ? { [PLAN]: disk } : {}, lookup: LOOKUP })
}

test('a replay fires each kind of notification exactly once, in order', () => {
  const fired = []
  let prev
  for (let s = 0; s <= 25; s += 0.5) {
    const next = snapshot(s)
    for (const n of notices(prev, next)) fired.push([s, n.kind, n.text])
    prev = next
  }
  assert.deepEqual(
    fired.map(f => f[1]),
    ['agentFinished', 'agentFailed', 'stepDone', 'turnEnded'],
  )
  for (const k of KINDS) assert.equal(fired.filter(f => f[1] === k).length, 1, k)
  assert.equal(fired[0][0], 10)
  assert.match(fired[0][2], /^Agent finished: Find callers \(Explore\)/)
  assert.match(fired[1][2], /^Agent failed: Check build \(general-purpose\)/)
  assert.equal(fired[2][2], 'Step done (1/2): Parse')
  assert.match(fired[3][2], /^Claude finished: build the tab/)
})

test('a first model, or another session, notifies nothing', () => {
  const done = snapshot(25)
  assert.deepEqual(notices(undefined, done), [])
  assert.deepEqual(notices({ ...snapshot(9), sessionId: 'other' }, done), [])
})

test('the step item: a spinner and counts while working, a tick and plan progress after', () => {
  const working = stepItem(snapshot(6))
  assert.equal(working.text, '$(loading~spin) 1/2 · 2 agents')
  assert.ok(working.tooltip.some(l => l.includes('Find callers · _Explore_')))
  assert.ok(working.tooltip.some(l => l.includes('**Step 1/2:** Parse')))
  assert.equal(stepItem(snapshot(25)).text, '$(check) 1/2')
  assert.equal(stepItem(undefined), undefined)

  // No checklist: the step's words stay in the hover, out of the status bar.
  const noPlan = m.buildModel({ now: T0 + 3000, sessionId: 's2', main: [prompt(0, 'go'), reply(1, [{ type: 'text', text: 'Reading the transcript format first.' }, use('r', 'Read', { file_path: 'x' })])].map(m.slim), lookup: LOOKUP })
  assert.equal(stepItem(noPlan).text, '$(loading~spin)')
  const hover = stepItem(noPlan).tooltip
  assert.ok(hover.some(l => l.startsWith('**Latest step:** Reading the transcript format first')), hover.join('\n'))
})

test('one update is one notice: a single event keeps its words, several become counts', () => {
  assert.equal(summarize([]), undefined)
  const finished = n => ({ kind: 'agentFinished', level: 'info', text: `Agent finished: a${n}` })
  const one = summarize([finished(1)])
  assert.deepEqual(one, { level: 'info', text: 'Agent finished: a1' })
  const many = summarize([
    finished(1),
    finished(2),
    finished(3),
    { kind: 'stepDone', level: 'info', text: 'Step done (3/7): Parse' },
    { kind: 'stepDone', level: 'info', text: 'Step done (4/7): Draw' },
    { kind: 'turnEnded', level: 'info', text: 'Claude finished: go' },
  ])
  assert.deepEqual(many, { level: 'info', text: '3 agents finished · 2 steps done (4/7) · Claude finished' })
  const bad = summarize([finished(1), { kind: 'agentFailed', level: 'warning', text: 'Agent failed: b' }])
  assert.deepEqual(bad, { level: 'warning', text: 'Agent failed: b · Agent finished: a1' })
})
