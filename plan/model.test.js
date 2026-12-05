// node --test plan/model.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const m = require('./model.js')
const { JsonlCache } = require('./sources.js')

const T0 = Date.parse('2026-10-14T05:00:00Z')
const at = s => new Date(T0 + s * 1000).toISOString()
let seq = 0

// Raw records in the shape Claude Code 2.1.296 writes them, trimmed to what matters.
const prompt = (s, text, extra = {}) => ({ type: 'user', timestamp: at(s), origin: { kind: 'human' }, cwd: 'B:\\repo', message: { role: 'user', content: [{ type: 'text', text }] }, ...extra })
const reply = (s, usage, content = [], extra = {}) => ({
  type: 'assistant',
  timestamp: at(s),
  message: { id: extra.id ?? `msg_${++seq}`, model: extra.model ?? 'claude-opus-5-5', stop_reason: extra.stop ?? 'tool_use', usage: { input_tokens: 2, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0, ...usage }, content },
})
const use = (id, name, input) => ({ type: 'tool_use', id, name, input })
const result = (s, id, text, extra = {}) => ({ type: 'user', timestamp: at(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: extra.is_error }] }, toolUseResult: extra.tur ?? {} })
const attach = (s, a) => ({ type: 'attachment', timestamp: at(s), attachment: a })

const LOOKUP = {
  skill: n => (n.startsWith('superpowers:') ? { key: 'plugin:superpowers', label: 'superpowers', kind: 'plugin' } : n.startsWith('plugin-dev:') ? { key: 'plugin:plugin-dev', label: 'plugin-dev', kind: 'plugin' } : { key: 'user', label: 'Your skills', kind: 'user' }),
  agent: t => (t.startsWith('plugin-dev:') ? { key: 'plugin:plugin-dev', label: 'plugin-dev', kind: 'plugin' } : { key: 'project', label: 'This project', kind: 'project' }),
  hook: c => (c === 'super-hook' ? { key: 'plugin:superpowers', label: 'superpowers', kind: 'plugin' } : { key: 'hooks:other', label: 'Other hooks', kind: 'hooks' }),
  mcp: s => ({ key: `mcp:${s}`, label: s, kind: 'mcp' }),
}

const slimAll = rs => rs.map(m.slim).filter(Boolean)
const build = (main, extra = {}) => m.buildModel({ now: T0 + 600_000, sessionId: 's1', main: slimAll(main), lookup: LOOKUP, ...extra })

test('usage counts once per message id, and splits new work from cached re-reads', () => {
  const u = { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 5000, output_tokens: 50 }
  const model = build([prompt(0, 'go'), reply(1, u, [{ type: 'text', text: 'a' }], { id: 'same' }), reply(2, u, [use('t1', 'Bash', { command: 'ls' })], { id: 'same' }), reply(3, u, [], { stop: 'end_turn' })])
  assert.equal(model.totals.requests, 2)
  assert.equal(model.totals.fresh, 2 * 160)
  assert.equal(model.totals.cacheRead, 10_000)
  assert.equal(model.totals.total, 2 * 5160)
  assert.equal(model.state, 'idle')
  assert.equal(model.model, 'Opus 5.5')
})

test('prompts are what a human typed: notifications drop, commands and pastes read cleanly', () => {
  const model = build([
    prompt(0, '<ide_opened_file>x.ts</ide_opened_file>fix the build'),
    { ...prompt(10, '<task-notification>done</task-notification>'), origin: { kind: 'task-notification' } },
    { ...prompt(20, '<command-name>/route</command-name><command-args>ebook</command-args>'), origin: null },
    prompt(30, '<pasted_content id="ab">Run the runbook\nstep two</pasted_content id="ab">\n'),
  ])
  assert.deepEqual(
    model.turns.map(t => t.text),
    ['fix the build', '/route ebook', '[pasted: Run the runbook step two]'],
  )
})

test('a checklist plan: each tick closes a step with the tokens and agents of its window', () => {
  const plan = '# Plan\n## Build\n- [ ] Parse transcript\n- [ ] Draw the tab\n## Ship\n- [ ] Install'
  const main = [
    prompt(0, 'make the tab'),
    reply(10, { output_tokens: 5 }, [use('w1', 'Write', { file_path: 'B:\\repo\\PLAN.md', content: plan })]),
    result(11, 'w1', 'ok'),
    reply(20, { output_tokens: 100 }, [use('b1', 'Bash', { command: 'node x' })]),
    reply(30, { output_tokens: 7 }, [use('e1', 'Edit', { file_path: 'B:\\repo\\PLAN.md', old_string: '- [ ] Parse transcript', new_string: '- [x] Parse transcript' })]),
    result(31, 'e1', 'ok'),
    reply(40, { output_tokens: 300 }, [use('b2', 'Bash', { command: 'node y' })]),
  ]
  const disk = { 'B:\\repo\\PLAN.md': plan.replace('- [ ] Parse', '- [x] Parse') }
  const model = build(main, { now: T0 + 50_000, planTexts: disk })
  const p = model.plan
  assert.equal(p.path, 'B:\\repo\\PLAN.md')
  assert.deepEqual([p.done, p.total], [1, 3])
  assert.deepEqual(p.steps.map(s => [s.group, s.state]), [['Build', 'done'], ['Build', 'running'], ['Ship', 'pending']])
  // Step 1: from the Write (10s) to the tick (30s): the 20s and 30s requests.
  assert.equal(p.steps[0].tokens.output, 107)
  assert.equal(p.steps[0].agents[0].name, 'main')
  // Step 2 runs from the tick to now.
  assert.equal(p.steps[1].tokens.output, 300)
  assert.equal(p.steps[2].tokens, undefined)
})

test('a failed edit does not tick a step; a file named like a plan wins over a chapter', () => {
  const main = [
    prompt(0, 'go'),
    reply(5, {}, [use('c1', 'Write', { file_path: 'B:\\repo\\ch01.md', content: '- [ ] exercise' })]),
    reply(6, {}, [use('w1', 'Write', { file_path: 'B:\\repo\\tasks.md', content: '- [ ] one\n- [ ] two' })]),
    reply(7, {}, [use('e1', 'Edit', { file_path: 'B:\\repo\\tasks.md', old_string: '- [ ] one', new_string: '- [x] one' })]),
    result(8, 'e1', 'String not found', { is_error: true }),
  ]
  const model = build(main)
  assert.equal(model.plan.path, 'B:\\repo\\tasks.md')
  assert.deepEqual(model.otherPlans, ['B:\\repo\\ch01.md'])
  assert.equal(model.plan.done, 0)
})

test('sub-agents: finished, running, background-handed-back and stale', () => {
  const main = [
    prompt(0, 'review'),
    reply(1, {}, [use('a1', 'Agent', { subagent_type: 'ebook-copy-editor', description: 'Copy edit ch 1', prompt: 'x' })]),
    result(100, 'a1', 'report text'),
    reply(101, {}, [use('a2', 'Agent', { subagent_type: 'plugin-dev:skill-reviewer', description: 'Review skill', run_in_background: true })]),
    result(102, 'a2', 'Async agent launched successfully.', { tur: { status: 'async_launched', agentId: 'bg1', resolvedModel: 'claude-sonnet-5-5' } }),
    reply(103, {}, [use('a3', 'Agent', { subagent_type: 'Explore', description: 'Find callers', run_in_background: true })]),
    result(104, 'a3', 'Async agent launched successfully.', { tur: { status: 'async_launched', agentId: 'bg2' } }),
  ]
  const sub = (id, toolUseId, type, records, mtime) => ({ id, meta: { agentType: type, description: `${type} job`, toolUseId }, records: slimAll(records), mtime })
  const now = T0 + 600_000
  const subagents = [
    sub('fg', 'a1', 'ebook-copy-editor', [reply(50, { output_tokens: 40 }, [use('x', 'Read', { file_path: 'ch1.md' })], { model: 'claude-sonnet-5-5' })], T0),
    sub('bg1', 'a2', 'plugin-dev:skill-reviewer', [reply(200, { output_tokens: 10, cache_creation_input_tokens: 1000 }, [use('y', 'Grep', { pattern: 'name' })])], now - 5_000),
    sub('bg2', 'a3', 'Explore', [reply(150, { output_tokens: 1 }, [use('h', 'SubagentHandback', {})])], T0),
    sub('lost', undefined, 'general-purpose', [reply(120, { output_tokens: 1 })], T0),
  ]
  const model = build(main, { now, subagents })
  const byId = Object.fromEntries(model.agents.map(a => [a.id, a]))
  assert.equal(byId.fg.state, 'done')
  assert.equal(byId.fg.model, 'Sonnet 5.5')
  assert.equal(byId.fg.tokens.output, 40)
  assert.equal(byId.bg1.state, 'running')
  assert.equal(byId.bg1.lastTool, 'Grep · name')
  assert.equal(byId.bg2.state, 'done')
  assert.equal(byId.lost.state, 'stopped')
  assert.equal(model.state, 'working')
  // The turn credits its agents by type.
  assert.deepEqual(model.turns[0].spawned.map(s => s.type), ['ebook-copy-editor', 'plugin-dev:skill-reviewer', 'Explore'])
  assert.ok(model.turns[0].agents.some(a => a.name === 'plugin-dev:skill-reviewer' && a.fresh === 1012))
})

test('plugins: unused listings are flagged with what they cost; used ones carry what they loaded', () => {
  const listing = '- superpowers:brainstorming: Use before creative work\n- superpowers:tdd: Use when implementing\n- plugin-dev:skill-development: Skill authoring help\n- graphify: Build a graph'
  const main = [
    attach(0, { type: 'skill_listing', isInitial: true, content: listing, names: ['superpowers:brainstorming', 'superpowers:tdd', 'plugin-dev:skill-development', 'graphify'] }),
    attach(0, { type: 'mcp_instructions_delta', addedNames: ['claude.ai Claude Docs'], addedBlocks: ['x'.repeat(400)] }),
    attach(0, { type: 'deferred_tools_delta', addedNames: ['mcp__claude_ai_Claude_Docs__create', 'WebFetch'] }),
    attach(0, { type: 'hook_success', hookName: 'SessionStart:startup', hookEvent: 'SessionStart', command: 'super-hook', content: '', stdout: JSON.stringify({ hookSpecificOutput: { additionalContext: 'y'.repeat(800) } }) }),
    attach(0, { type: 'hook_additional_context', hookName: 'SessionStart', content: ['y'.repeat(800)] }),
    prompt(1, 'brainstorm'),
    reply(2, {}, [use('s1', 'Skill', { skill: 'superpowers:brainstorming' })]),
    result(3, 's1', 'Launching skill: superpowers:brainstorming'),
    { type: 'user', timestamp: at(3), isMeta: true, sourceToolUseID: 's1', message: { role: 'user', content: [{ type: 'text', text: 'z'.repeat(2000) }] } },
    reply(4, {}, []),
    reply(5, {}, [], { stop: 'end_turn' }),
  ]
  const model = build(main)
  const rows = Object.fromEntries(model.sources.rows.map(r => [r.key, r]))
  assert.equal(rows['plugin:superpowers'].verdict, 'used')
  assert.equal(rows['plugin:superpowers'].invoked, 500)
  assert.equal(rows['plugin:superpowers'].hookInjected, 200, 'the aggregate hook_additional_context is not counted twice')
  assert.equal(rows['plugin:plugin-dev'].verdict, 'unused')
  assert.equal(rows['plugin:plugin-dev'].resent, rows['plugin:plugin-dev'].perRequest * 3)
  // Instructions and tool names of one server land in one row.
  assert.equal(rows['mcp:claude_ai_Claude_Docs'].perRequest, 100 + m.approxTokens('mcp__claude_ai_Claude_Docs__create\n'))
  assert.equal(rows['mcp:claude_ai_Claude_Docs'].verdict, 'unused')
  assert.deepEqual(model.sources.unusedNames.sort(), ['claude_ai_Claude_Docs', 'plugin-dev'])
  assert.equal(rows.user.verdict, 'unused')
  assert.equal(rows.user.switchable, false, 'a user skill is flagged but not counted as switch-off savings')
})

test('listing entries keep wrapped descriptions with their skill', () => {
  const e = m.listingEntries('- a: one\n  more of one\n- not-a-skill wrapped dash line\n- b:c', ['a', 'b:c'])
  assert.deepEqual([...e.keys()], ['a', 'b:c'])
  assert.match(e.get('a'), /wrapped dash line/)
})

test('a workflow state file gives phases, agents and their tokens', () => {
  const json = {
    workflowName: 'gate4-review',
    status: 'running',
    totalTokens: 999,
    workflowProgress: [
      { type: 'workflow_phase', index: 1, title: 'Technical auditor' },
      { type: 'workflow_agent', agentId: 'w1', label: 'tech · Part I', agentType: 'ebook-technical-auditor', model: 'claude-opus-5-5', state: 'done', tokens: 320_000, toolCalls: 78 },
      { type: 'workflow_phase', index: 2, title: 'Copy editor' },
      { type: 'workflow_agent', agentId: 'w2', label: 'copy · Part I', agentType: 'ebook-copy-editor', model: 'claude-sonnet-5-5', state: 'running' },
    ],
  }
  const subagents = [{ id: 'w2', workflowRun: 'wf_1', meta: { agentType: 'ebook-copy-editor', workflowPhase: 'Copy editor' }, records: slimAll([reply(30, { output_tokens: 9 })]), mtime: T0 + 590_000 }]
  const model = build([prompt(0, 'gate 4')], { workflows: [{ runId: 'wf_1', json }], subagents })
  const w = model.workflows[0]
  assert.equal(w.name, 'gate4-review')
  assert.deepEqual(w.phases.map(p => [p.title, p.state]), [['Technical auditor', 'done'], ['Copy editor', 'running']])
  assert.equal(w.phases[0].agents[0].tokens.fresh, 320_000)
  assert.equal(w.phases[1].agents[0].tokens.output, 9)
  assert.deepEqual([w.done, w.total], [1, 2])
  assert.equal(model.agents.length, 0, 'workflow agents show under their run, not twice')
  assert.equal(model.state, 'working')
})

test('the reader picks up appended lines and waits for a line still being written', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-'))
  const file = path.join(dir, 's.jsonl')
  const line = r => `${JSON.stringify(r)}\n`
  fs.writeFileSync(file, line(prompt(0, 'héllo ✓')))
  const cache = new JsonlCache()
  assert.equal(cache.read(file).records.length, 1)
  // Half a record, cut inside a multi-byte character.
  const next = Buffer.from(line(prompt(1, 'second ✓ prompt')))
  const cut = next.indexOf(Buffer.from('✓')) + 1
  fs.appendFileSync(file, next.subarray(0, cut))
  assert.equal(cache.read(file).records.length, 1)
  fs.appendFileSync(file, next.subarray(cut))
  const e = cache.read(file)
  assert.equal(e.records.length, 2)
  assert.equal(e.records[1].message.content[0].text, 'second ✓ prompt')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('a run still in flight, with no state file yet, is rebuilt from all its agents', () => {
  const now = T0 + 600_000
  const agent = (id, phase, s) => ({ id, workflowRun: 'wf_2', meta: { agentType: `t-${id}`, description: `${id} job`, workflowPhase: phase }, records: slimAll([reply(s, { output_tokens: 1 })]), mtime: now - 1000 })
  const model = build([prompt(0, 'run it')], { now, subagents: [agent('a', 'One', 10), agent('b', 'One', 11), agent('c', 'Two', 12)] })
  const w = model.workflows[0]
  assert.deepEqual(w.phases.map(p => [p.title, p.agents.length, p.state]), [['One', 2, 'running'], ['Two', 1, 'running']])
  assert.equal(w.status, 'running')
})

test('green dot: active right now means an agent running, a skill or tool this prompt, or a hook in the last 90 s', () => {
  const now = T0 + 600_000
  const ago = ms => new Date(now - ms).toISOString()
  const listing = '- superpowers:brainstorming: x\n- plugin-dev:skill-development: y\n- graphify: z'
  const names = ['superpowers:brainstorming', 'plugin-dev:skill-development', 'graphify']
  const main = [
    attach(0, { type: 'skill_listing', isInitial: true, content: listing, names }),
    { ...attach(0, { type: 'hook_success', hookName: 'PreToolUse:Bash', hookEvent: 'PreToolUse', command: 'other-old', stdout: '{}' }) },
    prompt(1, 'old prompt'),
    reply(2, {}, [use('old', 'Skill', { skill: 'graphify' })]),
    reply(3, {}, [], { stop: 'end_turn' }),
    { ...prompt(0, 'now'), timestamp: ago(60_000) },
    { ...reply(0, {}, [use('s1', 'Skill', { skill: 'superpowers:brainstorming' })]), timestamp: ago(50_000) },
    { ...reply(0, {}, [use('a1', 'Agent', { subagent_type: 'plugin-dev:skill-reviewer', description: 'r', run_in_background: true })]), timestamp: ago(40_000) },
    { ...result(0, 'a1', 'Async agent launched', { tur: { status: 'async_launched', agentId: 'r1' } }), timestamp: ago(39_000) },
    { ...attach(0, { type: 'hook_success', hookName: 'PreToolUse:Bash', hookEvent: 'PreToolUse', command: 'super-hook', stdout: '{}' }), timestamp: ago(20_000) },
    { ...reply(0, {}, [use('b', 'Bash', { command: 'ls' })]), timestamp: ago(10_000) },
  ]
  const subagents = [{ id: 'r1', meta: { agentType: 'plugin-dev:skill-reviewer', toolUseId: 'a1' }, records: slimAll([{ ...reply(0, {}, [use('g', 'Grep', { pattern: 'x' })]), timestamp: ago(5_000) }]), mtime: now - 5_000 }]
  const model = build(main, { now, subagents })
  const rows = Object.fromEntries(model.sources.rows.map(r => [r.key, r]))
  assert.deepEqual(rows['plugin:superpowers'].active, ['skill superpowers:brainstorming in use this prompt', 'hook ran 20s ago'])
  assert.deepEqual(rows['plugin:plugin-dev'].active, ['agent plugin-dev:skill-reviewer running'])
  assert.deepEqual(rows.user.active, [], 'a skill from an earlier prompt is used, not active')
  assert.deepEqual(rows['hooks:other'].active, [], 'a hook that ran ten minutes ago is not active')
  assert.equal(rows['plugin:superpowers'].items.find(i => i.name === 'superpowers:brainstorming').active, true)
  assert.deepEqual(model.sources.rows.slice(0, 2).map(r => r.label).sort(), ['plugin-dev', 'superpowers'], 'active rows sort first')

  // The same session once the turn ended and everything went quiet: no dots.
  const quiet = build([...main, { ...reply(0, {}, [], { stop: 'end_turn' }), timestamp: ago(1_000) }], { now: now + 300_000, subagents: [{ ...subagents[0], records: slimAll([{ ...reply(0, {}, [use('h', 'SubagentHandback', {})]), timestamp: ago(2_000) }]) }] })
  assert.deepEqual(quiet.sources.activeNames, [])
})

test('a cost-state from before a resume is marked stale', () => {
  const cost = { type: 'cost-state', totalCostUSD: 6.87, modelUsage: {} }
  assert.equal(build([prompt(0, 'a'), reply(1, {}, [], { stop: 'end_turn' }), cost]).reported.stale, false)
  assert.equal(build([prompt(0, 'a'), reply(1, {}, [], { stop: 'end_turn' }), cost, prompt(5, 'b'), reply(6, {})]).reported.stale, true)
})

test('auto steps: each progress note between tool calls is a step; short notes merge; a note-less stretch is an activity step', () => {
  const text = (s, t) => ({ type: 'text', text: t })
  const main = [
    prompt(0, 'fix the build'),
    // No note before the first tool calls: an activity step fills the gap.
    reply(1, { output_tokens: 1 }, [use('r1', 'Read', { file_path: 'a.js' })]),
    reply(2, { output_tokens: 2 }, [use('r2', 'Read', { file_path: 'b.js' }), use('g1', 'Grep', { pattern: 'x' })]),
    reply(3, { output_tokens: 4 }, [text(3, 'The build fails on a missing import. Adding it to the entry file:'), use('e1', 'Edit', { file_path: 'a.js' })]),
    // Shorter than 20 characters: joins the step above instead of starting one.
    reply(4, { output_tokens: 8 }, [text(4, 'Now the tests:'), use('b1', 'Bash', { command: 'npm test', description: 'Run tests' })]),
    reply(5, { output_tokens: 16 }, [text(5, '**All 19 tests pass.** Next, packaging the extension.'), use('b2', 'Bash', { command: 'vsce package' })]),
    reply(6, { output_tokens: 32 }, [text(6, 'Done: built and packaged.')], { stop: 'end_turn' }),
    prompt(20, 'what version is it?'),
    reply(21, { output_tokens: 64 }, [text(21, 'It is version 0.3.1, installed in both editors.')], { stop: 'end_turn' }),
  ]
  const model = build(main, { now: T0 + 30_000 })
  const s = model.autoSteps.steps
  assert.deepEqual(
    s.map(x => [x.group, x.kind, x.text]),
    [
      ['fix the build', 'activity', 'Read 2 files · searched 1 time'],
      ['fix the build', 'note', 'The build fails on a missing import'],
      ['fix the build', 'note', 'All 19 tests pass'],
      ['what version is it?', 'reply', 'It is version 0.3.1, installed in both editors'],
    ],
  )
  // The merged short note's command and tokens belong to the step before it.
  assert.equal(s[1].activity, 'Edited 1 file · ran 1 command')
  assert.equal(s[1].tokens.output, 4 + 8)
  assert.equal(s[0].tokens.output, 1 + 2)
  // The closing reply's request counts for the last step of its turn, which ends at the next prompt.
  assert.equal(s[2].tokens.output, 16 + 32)
  assert.equal(s[2].to, T0 + 20_000)
  assert.match(s[1].detail, /Adding it to the entry file/)
  assert.ok(s.every(x => x.state === 'done'))
  assert.equal(model.autoSteps.total, 4)
})

test('auto steps: the last step runs while the session works', () => {
  const main = [prompt(0, 'go'), reply(1, {}, [{ type: 'text', text: 'Reading the transcript format first.' }, use('r', 'Read', { file_path: 'x' })])]
  const model = build(main, { now: T0 + 5_000 })
  assert.deepEqual(model.autoSteps.steps.map(x => x.state), ['running'])
})

test('a superpowers plan on disk renders with task groups and short step titles, fenced code ignored', () => {
  const plan = [
    '# Widget Implementation Plan',
    '',
    '> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development.',
    '',
    '### Task 1: Parser',
    '',
    '**Files:** `src/parse.js`',
    '',
    '- [x] **Step 1: Write the failing test**',
    '',
    '```bash',
    '# run it',
    'node --test',
    '- [ ] not a step, an example inside a fence',
    '```',
    '',
    '- [ ] **Step 2: Implement parse()** so the test passes',
    '  and keeps the old API.',
    '',
    '### Task 2: Renderer',
    '',
    '- [ ] **Step 1: Draw rows.**',
  ].join('\n')
  const file = 'B:\repo\docs\superpowers\plans\2026-10-14-widget.md'
  const model = build([prompt(0, 'execute the plan'), reply(1, {})], { now: T0 + 60_000, diskPlans: [{ path: file, mtime: T0 + 30_000, text: plan }] })
  const p = model.plan
  assert.equal(p.path, file)
  assert.equal(p.external, true)
  assert.deepEqual(
    p.steps.map(s => [s.group, s.text, s.state]),
    [
      ['Task 1: Parser', 'Step 1: Write the failing test', 'done'],
      ['Task 1: Parser', 'Step 2: Implement parse()', 'running'],
      ['Task 2: Renderer', 'Step 1: Draw rows', 'pending'],
    ],
  )
  assert.equal(p.steps[1].detail, 'so the test passes and keeps the old API.')

  // One untouched since long before this session waits in the list instead.
  const old = build([prompt(0, 'other work'), reply(1, {})], { diskPlans: [{ path: file, mtime: T0 - 3 * 86_400_000, text: plan }] })
  assert.equal(old.plan, undefined)
  assert.deepEqual(old.otherPlans, [file])
})

test('bold-titled checklist items show the bold part, with the rest on hover', () => {
  const items = m.parsePlan('## Phase 1\n- [ ] **1.1 Auto steps.** When there is no checklist,\n  each note starts a step.\n- [x] Plain item with `code`')
  assert.deepEqual(
    items.map(i => [i.group, i.text, i.detail, i.done]),
    [
      ['Phase 1', '1.1 Auto steps', 'When there is no checklist, each note starts a step.', false],
      ['Phase 1', 'Plain item with code', undefined, true],
    ],
  )
  assert.equal(m.firstSentence('**Fixed.** The rest\nmore'), 'Fixed')
  assert.equal(m.firstSentence('Version 0.3.1 is out, see v2.1.296. Then more.'), 'Version 0.3.1 is out, see v2.1.296')
})

test('a plan-mode file from this session shows as an outline of headings', () => {
  const planModeFile = { path: 'C:\Users\me\.claude\plans\calm-otter.md', mtime: T0 + 10_000, text: '# Refactor\n\nprose\n\n## Context\n\ntext\n\n```sh\n# not a heading\n```\n\n## Steps\n### Move files' }
  const model = build([prompt(0, 'plan it'), reply(1, {})], { planModeFile })
  assert.deepEqual(model.outline.headings, [
    { level: 0, text: 'Refactor' },
    { level: 1, text: 'Context' },
    { level: 1, text: 'Steps' },
    { level: 2, text: 'Move files' },
  ])
  assert.equal(build([prompt(0, 'plan it')], { planModeFile: { ...planModeFile, mtime: T0 - 1 } }).outline, undefined)
})

test('a task /track submits as the user counts as a typed prompt; other plugin prompts do not', () => {
  const model = build([
    prompt(0, 'refactor the parser', { origin: { kind: 'plugin', name: 'usage-meter', asUser: true } }),
    prompt(5, 'a plugin talking', { origin: { kind: 'plugin', name: 'other' } }),
  ])
  assert.deepEqual(model.turns.map(t => t.text), ['refactor the parser'])
})

test('a plan written before the session starts its first step at the prompt, not at the first tick', () => {
  const main = [
    prompt(0, 'run this plan'),
    reply(10, { output_tokens: 50 }, [use('b1', 'Bash', { command: 'build' })]),
    reply(20, { output_tokens: 1 }, [use('e1', 'Edit', { file_path: 'B:\m\PLAN.md', old_string: '- [ ] **One.** x', new_string: '- [x] **One.** x' })]),
    result(21, 'e1', 'ok'),
  ]
  const model = build(main, { now: T0 + 30_000, planTexts: { 'B:\m\PLAN.md': '- [x] **One.** x\n- [ ] **Two.** y' } })
  assert.equal(model.plan.steps[0].tokens.output, 51)
})

test('plan-limit burn: each rise of the 5h window spreads over the requests before this session\'s reading', () => {
  const main = [
    prompt(0, 'first'),
    reply(10, { output_tokens: 300 }, [use('b1', 'Bash', { command: 'a' })]),
    reply(20, { output_tokens: 100 }, [], { stop: 'end_turn' }),
    prompt(100, 'second'),
    reply(110, { output_tokens: 400 }, [], { stop: 'end_turn' }),
  ]
  const R = '2026-10-14T09:00:00Z'
  const history = [
    { at: T0 - 60_000, session: 'other', h5: 10, h5Reset: R },
    // 10% -> 14%: this session's first turn, split 3:1 by its two requests.
    { at: T0 + 30_000, session: 's1', h5: 14, h5Reset: R },
    // Another session's reading in between takes its own rise.
    { at: T0 + 50_000, session: 'other', h5: 15, h5Reset: R },
    { at: T0 + 120_000, session: 's1', h5: 17, h5Reset: R },
  ]
  const model = build(main, { now: T0 + 130_000, history })
  const [t1, t2] = model.turns
  // weight = input 2 + output; 302 and 102 out of 404.
  assert.ok(Math.abs(t1.tokens.burn - 4) < 1e-9)
  assert.ok(Math.abs(t2.tokens.burn - 2) < 1e-9)
  assert.ok(Math.abs(model.totals.burn - 6) < 1e-9)
  assert.deepEqual({ ...model.limits }, { now: 17, resetsAt: R, sessionInWindow: 6, session: 6, readings: 2 })
  const steps = model.autoSteps.steps
  assert.ok(Math.abs(steps[0].tokens.burn - 4) < 1e-9, 'one step spans both of the turn requests')
})

test('plan-limit burn: a reset between readings counts from zero', () => {
  const main = [prompt(0, 'go'), reply(10, { output_tokens: 98 }, [], { stop: 'end_turn' })]
  const history = [
    { at: T0 - 1000, session: 's1', h5: 90, h5Reset: '2026-10-14T05:00:00Z' },
    { at: T0 + 20_000, session: 's1', h5: 3, h5Reset: '2026-10-14T10:00:00Z' },
  ]
  const model = build(main, { now: T0 + 30_000, history })
  assert.equal(model.limits.sessionInWindow, 3)
  assert.ok(Math.abs(model.totals.burn - 3) < 1e-9)
  assert.equal(build(main).limits, undefined, 'no history, no figures')
})

test('characters per token come from the first request; listing costs use them', () => {
  const listing = '- graphify: ' + 'x'.repeat(358)
  const main = [
    attach(0, { type: 'prompt_snapshot', systemPrompt: ['s'.repeat(2000)], tools: [{ name: 't', description: 'd'.repeat(1000) }] }),
    attach(0, { type: 'skill_listing', isInitial: true, content: listing, names: ['graphify'] }),
    prompt(1, 'hi'),
    reply(2, { input_tokens: 10, cache_creation_input_tokens: 990, cache_read_input_tokens: 0, output_tokens: 5 }, [], { stop: 'end_turn' }),
  ]
  const model = build(main)
  const snapshotChars = 2000 + JSON.stringify([{ name: 't', description: 'd'.repeat(1000) }]).length
  const chars = snapshotChars + listing.length + 'hi'.length
  assert.equal(model.calibration.measured, true)
  assert.equal(model.calibration.charsPerToken, Math.round((chars / 1000) * 100) / 100)
  const user = model.sources.rows.find(r => r.key === 'user')
  assert.equal(user.perRequest, Math.ceil(listing.length / model.calibration.charsPerToken))
  assert.deepEqual(build([prompt(0, 'x'), reply(1, {})]).calibration, { charsPerToken: 4, measured: false })
})

test('sub-agents carry their own listings: each is charged once per sub-agent request', () => {
  const listing = '- plugin-dev:skill-development: ' + 'x'.repeat(76) // 108 characters: 27 tokens at 4 per token
  const names = ['plugin-dev:skill-development']
  const main = [attach(0, { type: 'skill_listing', isInitial: true, content: listing, names }), prompt(1, 'go'), reply(2, {}), reply(3, {}, [], { stop: 'end_turn' })]
  const sub = (id, n) => ({
    id,
    meta: { agentType: 'Explore' },
    records: slimAll([attach(1, { type: 'skill_listing', isInitial: true, content: listing, names }), ...Array.from({ length: n }, (_, i) => reply(2 + i, {}))]),
    mtime: T0,
  })
  // A sub-agent without listings of its own adds nothing.
  const bare = { id: 'bare', meta: { agentType: 'Explore' }, records: slimAll([reply(2, {})]), mtime: T0 }
  const model = build(main, { subagents: [sub('a', 3), sub('b', 5), bare] })
  const row = model.sources.rows.find(r => r.key === 'plugin:plugin-dev')
  assert.equal(row.perRequest, 27)
  assert.equal(row.subResent, 27 * (3 + 5))
  assert.equal(row.resent, 27 * 2 + 27 * 8, 'main requests plus sub-agent requests')
  assert.equal(row.subAgents, 2)
  assert.equal(model.sources.subRequests, 3 + 5 + 1)
})

test('tool schemas ToolSearch loads count as cost on use for their server', () => {
  const entry = { name: 'mcp__claude_ai_Claude_Docs__create', description: 'd'.repeat(300), input_schema: { type: 'object' } }
  const len = JSON.stringify({ description: entry.description, input_schema: entry.input_schema }).length
  const main = [
    attach(0, { type: 'deferred_tools_delta', addedNames: ['mcp__claude_ai_Claude_Docs__create'] }),
    prompt(1, 'make a doc'),
    reply(2, {}, [use('ts', 'ToolSearch', { query: 'select:mcp__claude_ai_Claude_Docs__create' })]),
    { type: 'user', timestamp: at(3), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'ts', content: [{ type: 'tool_reference', tool_name: entry.name }] }] }, toolUseResult: { matches: [entry.name] } },
    attach(3, { type: 'deferred_tools_record', entries: [entry] }),
    reply(4, {}, [], { stop: 'end_turn' }),
  ]
  const row = build(main).sources.rows.find(r => r.key === 'mcp:claude_ai_Claude_Docs')
  assert.equal(row.onDemand, Math.ceil(len / 4))
  assert.equal(row.invoked, Math.ceil(len / 4))
  assert.equal(row.verdict, 'unused', 'loading a schema is not using the tool')
})

test('an unused plugin gets the router profile that drops it and keeps what was used', () => {
  const router = {
    pinned: ['remember'],
    profiles: [
      { name: 'meta', plugins: ['plugin-dev', 'superpowers', 'hookify'] },
      { name: 'ebook', plugins: ['pdf-guide-creator', 'superpowers'] },
      { name: 'plain', plugins: [] },
    ],
  }
  const listing = '- superpowers:brainstorming: a\n- plugin-dev:skill-development: b'
  const main = [
    attach(0, { type: 'skill_listing', isInitial: true, content: listing, names: ['superpowers:brainstorming', 'plugin-dev:skill-development'] }),
    prompt(1, 'go'),
    reply(2, {}, [use('s', 'Skill', { skill: 'superpowers:brainstorming' })]),
    reply(3, {}, [], { stop: 'end_turn' }),
  ]
  const rows = build(main, { router }).sources.rows
  const pd = rows.find(r => r.key === 'plugin:plugin-dev')
  assert.deepEqual(pd.route, { profile: 'ebook', command: '/route ebook', loses: [] })
  assert.equal(rows.find(r => r.key === 'plugin:superpowers').route, undefined, 'used plugins get no suggestion')
})

test('an agent another agent started is nested under it, and its answer there marks it done', () => {
  const main = [
    prompt(0, 'review'),
    reply(1, {}, [use('a1', 'Agent', { subagent_type: 'general-purpose', description: 'Lead' })]),
    result(100, 'a1', 'lead report'),
  ]
  const lead = { id: 'lead', meta: { agentType: 'general-purpose', description: 'Lead', toolUseId: 'a1' }, records: slimAll([reply(5, {}, [use('n1', 'Agent', { subagent_type: 'Explore', description: 'Helper' })]), result(30, 'n1', 'helper report')]), mtime: T0 }
  const helper = { id: 'helper', meta: { agentType: 'Explore', description: 'Helper', toolUseId: 'n1' }, records: slimAll([reply(10, {}, [use('g', 'Grep', { pattern: 'x' })])]), mtime: T0 }
  const model = build(main, { subagents: [lead, helper] })
  const byId = Object.fromEntries(model.agents.map(a => [a.id, a]))
  assert.equal(byId.helper.parent, 'lead')
  assert.equal(byId.lead.parent, undefined)
  assert.equal(byId.helper.state, 'done', 'its answer came back to the lead, not to the main thread')
})

test('timeline: the most agents at once, and stretches over three flagged; back-to-back runs do not overlap', () => {
  const sub = (id, from, to) => ({ id, meta: { agentType: 'Explore', description: id }, records: slimAll([reply(from, {}), reply(to, {}, [use(`h${id}`, 'SubagentHandback', {})])]), mtime: T0 })
  const subagents = [sub('a', 10, 50), sub('b', 20, 60), sub('c', 30, 70), sub('d', 40, 45), sub('e', 70, 80)]
  const t = build([prompt(0, 'fan out')], { subagents }).timeline
  assert.equal(t.peak, 4)
  assert.deepEqual(t.over.map(o => [(o.from - T0) / 1000, (o.to - T0) / 1000, o.count]), [[40, 45, 4]])
  assert.equal(t.bars.length, 5)
  assert.equal((t.start - T0) / 1000, 10)
  assert.equal((t.end - T0) / 1000, 80)
  // c ends at 70 as e starts: never more than one of them.
  const quiet = build([prompt(0, 'one by one')], { subagents: [sub('c', 30, 70), sub('e', 70, 80)] }).timeline
  assert.deepEqual([quiet.peak, quiet.over.length], [1, 0])
})

test('format drift: a transcript without the fields this tab reads says so instead of showing zeros', () => {
  const noUsage = r => ({ ...r, message: { ...r.message, usage: undefined } })
  const main = [prompt(0, 'go'), ...Array.from({ length: 6 }, (_, i) => noUsage(reply(i + 1, {})))]
  const w = build(main).warnings
  assert.ok(w.some(x => x.startsWith('No request in this transcript carries usage figures')))
  assert.ok(w.some(x => x.startsWith('No skill or agent listing was found')))
  const healthy = build([attach(0, { type: 'skill_listing', isInitial: true, content: '- a: b', names: ['a'] }), prompt(0, 'go'), reply(1, {})])
  assert.deepEqual(healthy.warnings, [])
  assert.equal(build([{ ...prompt(0, 'go'), version: '2.1.296' }, reply(1, {})]).version, '2.1.296')
})
