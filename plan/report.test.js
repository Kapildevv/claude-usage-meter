// node --test plan/report.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const m = require('./model.js')
const { toMarkdown } = require('./report.js')

const T0 = Date.parse('2026-10-14T05:00:00Z')
const at = s => new Date(T0 + s * 1000).toISOString()
let seq = 0
const prompt = (s, text) => ({ type: 'user', timestamp: at(s), origin: { kind: 'human' }, version: '2.1.296', message: { role: 'user', content: [{ type: 'text', text }] } })
const reply = (s, content = [], stop = 'tool_use') => ({ type: 'assistant', timestamp: at(s), message: { id: `m${++seq}`, model: 'claude-opus-5-5', stop_reason: stop, usage: { input_tokens: 2, output_tokens: 100 }, content } })
const LOOKUP = { skill: () => ({ key: 'plugin:plugin-dev', label: 'plugin-dev', kind: 'plugin' }), agent: () => ({ key: 'project', label: 'p', kind: 'project' }), hook: () => ({ key: 'h', label: 'h', kind: 'hooks' }), mcp: s => ({ key: s, label: s, kind: 'mcp' }) }

test('the export reads as markdown: totals, plan, prompts and plugins, with pipes kept inside cells', () => {
  const PLAN = 'B:\\r\\PLAN.md'
  const main = [
    { type: 'attachment', timestamp: at(0), attachment: { type: 'skill_listing', isInitial: true, content: '- plugin-dev:x: y', names: ['plugin-dev:x'] } },
    prompt(0, 'build a | b'),
    reply(1, [{ type: 'tool_use', id: 'w', name: 'Write', input: { file_path: PLAN, content: '## Build\n- [x] **Parse.** it\n- [ ] Draw' } }]),
    reply(2, [], 'end_turn'),
  ]
  const model = m.buildModel({
    now: T0 + 60_000,
    sessionId: 'abc',
    main: main.map(m.slim).filter(Boolean),
    planTexts: { [PLAN]: '## Build\n- [x] **Parse.** it\n- [ ] Draw' },
    lookup: LOOKUP,
    router: { pinned: [], profiles: [{ name: 'plain', plugins: [] }] },
  })
  const md = toMarkdown(model)
  assert.match(md, /^# build a \\\| b\n/)
  assert.match(md, /Session `abc` · idle · Opus 5\.5 · Claude Code 2\.1\.296/)
  assert.match(md, /\| New tokens \(input \+ cache writes \+ output\) \| 204 \|/)
  assert.match(md, /## Plan: 1\/2 steps/)
  // Written already ticked: Parse owns no request; Draw has the one after it.
  assert.match(md, /\*\*Build\*\*\n\n- \[x\] Parse · 0 tokens\n- \[ \] Draw · 102 tokens\n/)
  assert.match(md, /1\. build a \\\| b · 204 new/)
  assert.match(md, /\| plugin-dev \| unused \|.*\| `\/route plain` then \/reload-plugins \|/)
  assert.doesNotMatch(md, /\n{3,}/)
})
