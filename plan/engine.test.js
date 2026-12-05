// node --test plan/engine.test.js — the disk side against temporary folders.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Engine, acrossSessions } = require('./engine.js')
const { findAgentFile, parseRouter, listSessions, readAgentDetail, superpowersPlans, newestPlanModeFile } = require('./sources.js')

const T0 = Date.parse('2026-10-14T05:00:00Z')
const at = s => new Date(T0 + s * 1000).toISOString()
const line = r => `${JSON.stringify(r)}\n`
// A source no machine has installed, so the lookup files it the same way everywhere.
const SKILL = 'zz-not-installed:skill-a'
const listing = { type: 'attachment', timestamp: at(0), attachment: { type: 'skill_listing', isInitial: true, content: `- ${SKILL}: ${'x'.repeat(40)}`, names: [SKILL] } }
const prompt = s => ({ type: 'user', timestamp: at(s), origin: { kind: 'human' }, cwd: os.tmpdir(), message: { role: 'user', content: [{ type: 'text', text: 'go' }] } })
let n = 0
const reply = (s, content = []) => ({ type: 'assistant', timestamp: at(s), message: { id: `m${++n}`, model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content } })

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'plan-engine-'))
const settle = engine =>
  new Promise(resolve => {
    const wait = () => (engine.pumping ? setTimeout(wait, 5) : resolve())
    wait()
  })

test('verdicts across the project: other sessions are summarised in the background and cached by size and time', async () => {
  const dir = tmp()
  const write = (name, records, age) => {
    const file = path.join(dir, `${name}.jsonl`)
    fs.writeFileSync(file, records.map(line).join(''))
    const t = new Date(Date.now() - age)
    fs.utimesSync(file, t, t)
    return file
  }
  // Three earlier sessions loaded the skill and never used it; one used it.
  write('s1', [listing, prompt(1), reply(2)], 40_000)
  write('s2', [listing, prompt(1), reply(2), reply(3)], 30_000)
  write('s3', [listing, prompt(1), reply(2, [{ type: 'tool_use', id: 'k', name: 'Skill', input: { skill: SKILL } }])], 20_000)
  const current = write('now', [listing, prompt(1), reply(2)], 0)
  const cacheFile = path.join(dir, 'cache', 'scan.json')

  const engine = new Engine({ cacheFile, scanSessions: 20 })
  const session = { id: 'now', file: current }
  const first = engine.build({ session })
  assert.deepEqual(first.model.sources.across, { sessions: 1, pending: 3 }, 'the first build does not wait for the scan')
  await settle(engine)
  const second = engine.build({ session, since: first.signature })
  assert.ok(second.model, 'a finished scan changes the signature, so the model is sent again')
  const row = second.model.sources.rows.find(r => r.key === 'account:zz-not-installed')
  assert.deepEqual(second.model.sources.across, { sessions: 4, pending: 0 })
  assert.equal(row.across.loaded, 4)
  assert.equal(row.across.unused, 3)
  assert.equal(row.across.used, 1)
  // One request in each session but s2, which made two.
  assert.equal(row.across.resent, row.perRequest * (1 + 1 + 2 + 1), 'its re-sends in all four sessions')

  // A new engine reads the cache instead of scanning again.
  const again = new Engine({ cacheFile })
  again.build({ session })
  assert.equal(again.queue.length, 0)
  assert.equal(again.pumping, undefined)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('acrossSessions counts loaded, unused and used per source', () => {
  const r = (verdict, perRequest, resent) => ({ key: 'k', verdict, perRequest, resent })
  assert.deepEqual(acrossSessions([[r('unused', 5, 50)], [r('used', 5, 20)], [r('idle', 0, 0)]]).k, { loaded: 2, unused: 1, used: 1, resent: 70 })
})

test('router profiles and pins come from router.ps1; the computed full profile is left out', () => {
  const ps1 = [
    "$PINNED = @(",
    "  # 'old@market'   # commented out",
    "  'remember@claude-plugins-official'",
    ")",
    "$PROFILES = [ordered]@{",
    "  'meta'       = @{",
    "    Desc    = 'Authoring plugins'",
    "    Plugins = @(",
    "      'plugin-dev@claude-plugins-official',",
    "      'superpowers@claude-plugins-official')",
    "  }",
    "  'plain'      = @{",
    "    Desc    = 'Pinned only'",
    "    Plugins = @()",
    "  }",
    "  'full'       = @{",
    "    Plugins = @($COST.Keys)",
    "  }",
    "}",
  ].join('\n')
  assert.deepEqual(parseRouter(ps1), {
    pinned: ['remember'],
    profiles: [
      { name: 'meta', plugins: ['plugin-dev', 'superpowers'] },
      { name: 'plain', plugins: [] },
    ],
  })
})

test('plan files on disk: superpowers plans under the project, the newest plan-mode file', () => {
  const root = tmp()
  const plans = path.join(root, 'docs', 'superpowers', 'plans')
  fs.mkdirSync(plans, { recursive: true })
  fs.writeFileSync(path.join(plans, 'a.md'), '- [ ] one')
  fs.writeFileSync(path.join(plans, 'notes.txt'), 'not a plan')
  const found = superpowersPlans(root)
  assert.deepEqual(found.map(p => [path.basename(p.path), p.text]), [['a.md', '- [ ] one']])

  const mode = path.join(root, 'plans')
  fs.mkdirSync(mode)
  fs.writeFileSync(path.join(mode, 'old.md'), '# Old')
  fs.writeFileSync(path.join(mode, 'new.md'), '# New')
  fs.utimesSync(path.join(mode, 'old.md'), new Date(T0), new Date(T0))
  assert.equal(path.basename(newestPlanModeFile(mode).path), 'new.md')
  assert.equal(listSessions(path.join(root, 'none')).length, 0)
  fs.rmSync(root, { recursive: true, force: true })
})

test('agent detail: the first prompt and the last message, read from the agent\'s own file', () => {
  const dir = tmp()
  const session = path.join(dir, 'sess.jsonl')
  fs.writeFileSync(session, '')
  const agents = path.join(dir, 'sess', 'subagents', 'workflows', 'wf_1')
  fs.mkdirSync(agents, { recursive: true })
  const records = [
    { type: 'user', message: { role: 'user', content: 'Audit chapter 3 against the outline.' } },
    { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Reading the outline first.' }] } },
    { type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'Chapter 3 passes.' }] } },
    { type: 'assistant', message: { id: 'm2', content: [{ type: 'tool_use', id: 'x', name: 'SubagentHandback', input: {} }] } },
    { type: 'assistant', message: { id: 'm2', content: [{ type: 'text', text: 'Two minor notes follow.' }] } },
  ]
  fs.writeFileSync(path.join(agents, 'agent-abc123.jsonl'), records.map(line).join(''))
  const d = readAgentDetail(session, 'abc123')
  assert.equal(d.prompt, 'Audit chapter 3 against the outline.')
  assert.equal(d.report, 'Chapter 3 passes.\nTwo minor notes follow.')
  assert.equal(d.records, 5)
  assert.equal(path.basename(d.file), 'agent-abc123.jsonl')
  assert.equal(d.handedBack, false)

  // A handback carries the report itself.
  records.push({ type: 'assistant', message: { id: 'm3', content: [{ type: 'tool_use', id: 'h', name: 'SubagentHandback', input: { message: '### Verdict\nPASS' } }] } })
  fs.writeFileSync(path.join(agents, 'agent-abc123.jsonl'), records.map(line).join(''))
  assert.equal(readAgentDetail(session, 'abc123').report, '### Verdict\nPASS')
  assert.equal(readAgentDetail(session, '../abc123'), undefined, 'ids that are not plain names find nothing')
  assert.equal(findAgentFile(session, 'zzz'), undefined)
  fs.rmSync(dir, { recursive: true, force: true })
})
