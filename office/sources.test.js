'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { OfficeReader, parseAgentFile, parseRunTail, repoOf, runState } = require('./sources.js')
const { transcriptFor } = require('../robot/sources.js')

const MIN = 60_000
const NOW = Date.parse('2026-12-26T12:00:00Z')
const SID = 'aaaaaaaa-1111-2222-3333-444444444444'
const iso = ms => new Date(ms).toISOString()
const line = rec => JSON.stringify(rec)
const says = (at, ...content) => line({ type: 'assistant', timestamp: iso(at), message: { content } })
const use = (id, name, input = {}) => ({ type: 'tool_use', id, name, input })
const result = (at, id) => line({ type: 'user', timestamp: iso(at), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'office-'))
function put(file, text, at) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
  if (at) fs.utimesSync(file, at / 1000, at / 1000)
}

test('an agent file: name, about and whether it leads; text without a name is not an agent', () => {
  assert.deepEqual(parseAgentFile('---\nname: ceo\ndescription: "Runs the build: all of it"\ntools: Agent(fixer, qa), Read\n---\nbody'), { name: 'ceo', about: 'Runs the build: all of it', lead: true })
  assert.deepEqual(parseAgentFile('\uFEFF---\r\nname: fixer\r\ndescription: >\r\n  Fixes what\r\n  reviews find\r\ntools:\r\n  - Read\r\n---\r\n'), { name: 'fixer', about: 'Fixes what reviews find', lead: false })
  assert.equal(parseAgentFile('---\nname: boss\ntools:\n  - Agent\n---\n').lead, true)
  assert.equal(parseAgentFile('---\nname: study-ceo\n---\n').lead, true)
  assert.equal(parseAgentFile('---\nname: product-manager\ntools: Read\n---\n').lead, false)
  assert.equal(parseAgentFile('# Notes\nname: not-an-agent'), undefined)
  assert.equal(parseAgentFile('---\ndescription: no name\n---\n'), undefined)
})

test('a run tail: the tool still open, and closed once its result is in', () => {
  const open = parseRunTail([says(NOW - 9000, use('t1', 'Read')), result(NOW - 8000, 't1'), says(NOW - 7000, use('t2', 'Bash'))].join('\n'))
  assert.equal(open.open, 'Bash')
  assert.equal(open.tool, 'Bash')
  // Two calls at once: the first result does not close the second.
  const two = parseRunTail([says(NOW, use('t1', 'Read'), use('t2', 'Bash')), result(NOW, 't2')].join('\n'))
  assert.equal(two.open, 'Read')
  assert.equal(parseRunTail([says(NOW, use('t1', 'Read')), result(NOW, 't1')].join('\n')).open, undefined)
})

test('a run tail: messages both ways with their time, never their text', () => {
  const t = parseRunTail(
    [
      line({ type: 'user', timestamp: iso(NOW - 5000), isMeta: true, origin: { kind: 'coordinator' }, message: { content: 'The coordinator sent a message: secret' } }),
      line({ type: 'user', timestamp: iso(NOW - 4000), message: { content: '<teammate-message teammate_id="reader" color="blue">secret</teammate-message>' } }),
      says(NOW - 3000, use('m1', 'SendMessage', { to: 'fixer', summary: 'secret', message: 'secret' })),
      line({ type: 'user', timestamp: iso(NOW - 2000), origin: { kind: 'task-notification' }, message: { content: '[SYSTEM NOTIFICATION' } }),
      '{"type":"user","cut off',
    ].join('\n'),
  )
  assert.deepEqual(t.messages, [
    { at: NOW - 5000, from: 'main' },
    { at: NOW - 4000, from: 'reader' },
    { at: NOW - 3000, to: 'fixer' },
  ])
  assert.doesNotMatch(JSON.stringify(t), /secret/)
})

test('a run tail: an interruption is seen, and work after it clears it', () => {
  const stop = line({ type: 'user', timestamp: iso(NOW), message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } })
  assert.equal(parseRunTail([says(NOW, use('t', 'Bash')), stop].join('\n')).interrupted, true)
  assert.equal(parseRunTail([stop, says(NOW, use('t', 'Bash'))].join('\n')).interrupted, false)
})

test('working or not: the cases measured on real records', () => {
  const run = over => runState({ finished: false, wroteAt: NOW - 1000, markedAt: NOW - 30 * MIN, open: undefined, interrupted: false, ownerStart: NOW - 600 * MIN, ...over }, NOW)
  assert.equal(run({}), 'working')
  assert.equal(run({ finished: true, markedAt: NOW - 1000 }), 'done')
  assert.equal(run({ finished: true, markedAt: NOW - 20 * MIN }), 'working') // woken by a message after its report
  assert.equal(run({ wroteAt: NOW - 6 * MIN }), 'stopped') // silent, nothing open
  assert.equal(run({ wroteAt: NOW - 11 * MIN, open: 'Bash' }), 'working') // a long test run
  assert.equal(run({ wroteAt: NOW - 29 * MIN, open: 'Bash' }), 'working') // of 40,126 real ones the slowest answer came after 28.8 minutes
  assert.equal(run({ wroteAt: NOW - 31 * MIN, open: 'Bash' }), 'stopped')
  assert.equal(run({ wroteAt: NOW - 31 * MIN, open: 'PowerShell' }), 'stopped')
  assert.equal(run({ wroteAt: NOW - 40 * MIN, open: 'Agent' }), 'working') // waiting for its own helper
  assert.equal(run({ wroteAt: NOW - 61 * MIN, open: 'Agent' }), 'stopped')
  // What the tab recorded about its end settles it, until the agent writes again.
  assert.equal(run({ open: 'Bash', ended: { at: NOW, ok: false } }), 'stopped')
  assert.equal(run({ ended: { at: NOW, ok: true } }), 'done')
  assert.equal(run({ ended: { at: NOW - MIN, ok: true } }), 'working')
  assert.equal(run({ interrupted: true }), 'stopped')
  assert.equal(run({ wroteAt: NOW - 2 * MIN, open: 'Bash', ownerStart: NOW - MIN }), 'stopped') // its tab was restarted since
})

test('the repository of a folder: found upwards, and a worktree belongs to its main folder', () => {
  const dir = temp()
  const main = path.join(dir, 'app')
  const wt = path.join(dir, 'app-wt')
  fs.mkdirSync(path.join(main, '.git', 'worktrees', 'app-wt'), { recursive: true })
  fs.mkdirSync(path.join(main, 'lib', 'deep'), { recursive: true })
  put(path.join(wt, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'app-wt').replace(/\\/g, '/')}\n`)
  fs.mkdirSync(path.join(dir, 'plain'))
  assert.equal(repoOf(path.join(main, 'lib', 'deep')), main)
  assert.equal(repoOf(wt), main)
  assert.equal(repoOf(path.join(dir, 'plain')), path.join(dir, 'plain'))
})

/** A computer with one repository, one open tab and the agents given. */
function computer({ agents = {}, runs = [], status = 'busy', head = '', alive = () => true, extra = [] } = {}) {
  const home = temp()
  const root = path.join(home, 'work', 'app')
  fs.mkdirSync(path.join(root, '.git'), { recursive: true })
  for (const [name, text] of Object.entries(agents)) put(path.join(root, '.claude', 'agents', name), text)
  const session = (pid, id, cwd, over = {}) => put(path.join(home, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: id, cwd, status, startedAt: NOW - 600 * MIN, statusUpdatedAt: NOW - MIN, ...over }))
  session(11, SID, root)
  for (const e of extra) session(...e)
  const main = transcriptFor(home, root, SID)
  put(main, `${head}${line({ type: 'ai-title', aiTitle: 'Build the app' })}\n`)
  const sub = path.join(main.slice(0, -6), 'subagents')
  fs.mkdirSync(sub, { recursive: true })
  for (const r of runs) {
    const dir = r.wf ? path.join(sub, 'workflows', r.wf) : sub
    put(path.join(dir, `agent-${r.id}.meta.json`), JSON.stringify({ agentType: r.type, description: r.label, ...(r.finished ? { finished: true } : {}) }), r.markedAt ?? r.at)
    put(path.join(dir, `agent-${r.id}.jsonl`), `${[line({ type: 'user', timestamp: iso(r.from), message: { content: 'secret prompt' } }), ...(r.lines ?? [])].join('\n')}\n`, r.at)
  }
  // The clock of a look's budget stands still: on a busy computer a file would be left for the next look, as it should, but not here.
  return { home, root, sub, reader: new OfficeReader({ home, alive, now: () => NOW, tick: () => 0 }) }
}

test('a snapshot: roster, tab, runs at work and just finished; old ones only as the last job', () => {
  const { root, reader } = computer({
    head: `${line({ type: 'agent-setting', agentSetting: 'ceo' })}\n`,
    agents: { 'ceo/ceo.md': '---\nname: ceo\ntools: Agent(fixer)\n---\n', 'fixer.md': '---\nname: fixer\ndescription: Fixes\n---\n', 'fixer/notes.md': 'no header' },
    runs: [
      { id: 'a1', type: 'fixer', label: 'Fix sign-out', from: NOW - 10 * MIN, at: NOW - 3 * MIN, lines: [says(NOW - 3 * MIN, use('t', 'Bash'))] },
      { id: 'a2', type: 'general-purpose', label: 'Look up', finished: true, from: NOW - 9 * MIN, at: NOW - 4000 },
      { id: 'a3', type: 'fixer', label: 'Old job', finished: true, from: NOW - 90 * MIN, at: NOW - 80 * MIN },
      { id: 'a4', type: 'workflow-subagent', label: 'check', wf: 'wf_1', from: NOW - MIN, at: NOW - 1000 },
    ],
  })
  const s = reader.snapshot({ folders: [path.join(root, 'lib')] })
  assert.equal(s.repo.label, 'app')
  assert.deepEqual(s.roster.map(a => [a.name, a.lead]), [['ceo', true], ['fixer', false]])
  assert.deepEqual(s.tabs.map(t => [t.id, t.title, t.role, t.status]), [[SID, 'Build the app', 'ceo', 'busy']])
  assert.deepEqual(s.runs.map(r => [r.id, r.type, r.state, r.tab]), [['a1', 'fixer', 'working', SID], ['a2', 'general-purpose', 'done', SID], ['a4', 'workflow-subagent', 'working', SID]])
  const a1 = s.runs[0]
  assert.equal(a1.label, 'Fix sign-out')
  assert.equal(a1.tool, 'Bash')
  assert.equal(a1.startedAt, NOW - 10 * MIN)
  assert.deepEqual(s.lastJobs.fixer, { label: 'Old job', at: NOW - 80 * MIN })
  // What ended longer ago, for sets of jobs: names and times only.
  assert.deepEqual(s.past, [{ id: 'a3', type: 'fixer', label: 'Old job', tab: SID, state: 'done', startedAt: NOW - 90 * MIN, endedAt: NOW - 80 * MIN }])
  assert.doesNotMatch(JSON.stringify(s), /secret/)
})

test('a snapshot: a closed tab has no figures, and its agents are not at work', () => {
  const { root, reader } = computer({ alive: () => false, runs: [{ id: 'a1', type: 'x', label: 'y', from: NOW - MIN, at: NOW - 1000 }] })
  const s = reader.snapshot({ folders: [root] })
  assert.deepEqual([s.tabs, s.runs], [[], []])
})

test('which repository: the window\'s own first, another by choice, an unknown choice ignored', () => {
  const other = path.join(temp(), 'other')
  fs.mkdirSync(path.join(other, '.git'), { recursive: true })
  const { root, reader } = computer({ extra: [[12, SID.replace(/a/g, 'b'), other]] })
  const s = reader.snapshot({ folders: [root] })
  assert.deepEqual(s.repos.map(r => [r.label, r.tabs]), [['app', 1], ['other', 1]])
  assert.equal(s.repo.label, 'app')
  assert.equal(reader.snapshot({ folders: [root], pick: s.repos[1].key }).repo.label, 'other')
  assert.equal(reader.snapshot({ folders: [root], pick: 'C:/Windows' }).repo.label, 'app')
  // A window without a folder shows a repository someone works in.
  assert.equal(reader.snapshot({ folders: [] }).tabs.length, 1)
})

test('a run is read again when it grows, and an unreadable one is left out', () => {
  const { root, sub, reader } = computer({ runs: [{ id: 'a1', type: 'x', label: 'y', from: NOW - MIN, at: NOW - 1000 }] })
  assert.equal(reader.snapshot({ folders: [root] }).runs[0].tool, undefined)
  const file = path.join(sub, 'agent-a1.jsonl')
  put(file, `${fs.readFileSync(file, 'utf8')}${says(NOW, use('t', 'Grep'))}\n`, NOW)
  put(path.join(sub, 'agent-a9.meta.json'), '{"agentType":')
  put(path.join(sub, 'agent-a9.jsonl'), '')
  const s = reader.snapshot({ folders: [root] })
  assert.deepEqual(s.runs.map(r => [r.id, r.tool]), [['a1', 'Grep']])
})

test('a big roster is read a piece at a time: no look opens files for longer than its budget', () => {
  const agents = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`a${i}.md`, `---\nname: a${i}\n---\n`]))
  const { home, root } = computer({ agents })
  let clock = 0
  // Every look at the clock costs 40 ms: with a budget of 100 ms a pass opens a few files and stops.
  const reader = new OfficeReader({ home, alive: () => true, now: () => NOW, tick: () => (clock += 40), budget: 100 })
  const sizes = []
  for (let i = 0; i < 6; i++) sizes.push(reader.snapshot({ folders: [root] }).roster.length)
  assert.ok(sizes[0] > 0 && sizes[0] < 6, `first pass read ${sizes[0]}`)
  assert.equal(sizes[5], 6)
})

const ended = (at, id, status) => line({ type: 'user', timestamp: iso(at), message: { content: `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>secret</summary>` } })

test('an agent that failed or was stopped goes idle at once, from what its tab recorded', () => {
  const at = NOW - 30_000
  const busy = id => ({ id, type: 'x', label: id, from: NOW - 9 * MIN, at, lines: [says(at, use('t', 'Bash'))] })
  const { root, reader } = computer({
    head: `${[ended(NOW - 20_000, 'a1', 'failed'), says(NOW - 20_000, use('s', 'TaskStop', { task_id: 'a2' })), ended(NOW - 5 * MIN, 'a3', 'completed'), ended(NOW, 'a4', 'running')].join('\n')}\n`,
    runs: ['a1', 'a2', 'a3', 'a4', 'a5'].map(busy),
  })
  const s = reader.snapshot({ folders: [root] })
  assert.deepEqual(s.runs.map(r => [r.id, r.state]), [['a1', 'stopped'], ['a2', 'stopped'], ['a3', 'working'], ['a4', 'working'], ['a5', 'working']])
  assert.doesNotMatch(JSON.stringify(s), /secret/)
})

test('files in a shape it does not know are counted, once they stay that way', () => {
  const started = id => line({ type: 'user', timestamp: iso(NOW), message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] }, toolUseResult: { status: 'async_launched', agentId: id } })
  const { home, root, sub } = computer({ head: `${started('a1')}\n${started('gone')}\n`, runs: [{ id: 'a1', type: 'x', label: 'y', from: NOW - MIN, at: NOW - 1000 }] })
  put(path.join(sub, 'agent-b1.jsonl'), 'a new kind of record\n', NOW) // no .meta.json beside it
  put(path.join(sub, 'agent-b2.jsonl'), '{"kind":"turn"}\n', NOW)
  put(path.join(sub, 'agent-b2.meta.json'), '{"agentType":"x"}', NOW)
  put(path.join(sub, 'agent-b3.jsonl'), 'old\n', NOW - 60 * MIN) // nobody is waiting for this one
  let now = NOW
  const reader = new OfficeReader({ home, alive: () => true, now: () => now })
  assert.equal(reader.snapshot({ folders: [root] }).unreadable, 0) // it may be half written
  now += 16_000
  assert.equal(reader.snapshot({ folders: [root] }).unreadable, 3) // b1, b2, and 'gone', which left no file at all
  put(path.join(sub, 'agent-b1.meta.json'), '{"agentType":"x"}', NOW)
  put(path.join(sub, 'agent-b1.jsonl'), `${says(NOW, use('t', 'Read'))}\n`, NOW)
  assert.equal(reader.snapshot({ folders: [root] }).unreadable, 2)
})

test('old jobs are dated a few at a time, the newest first, within the budget of a look', () => {
  let ms = 0
  const { root, home } = computer({ runs: Array.from({ length: 5 }, (_, i) => ({ id: `b${i}`, type: 'x', label: `job ${i}`, finished: true, from: NOW - 90 * MIN, at: NOW - (80 - i) * MIN })) })
  const reader = new OfficeReader({ home, alive: () => true, now: () => NOW, tick: () => (ms += 10), budget: 20 })
  const first = reader.snapshot({ folders: [root] }).past.map(r => r.id)
  assert.ok(first.length >= 1 && first.length < 5 && first[0] === 'b4', first.join())
  for (let i = 0; i < 5; i++) reader.snapshot({ folders: [root] })
  assert.equal(reader.snapshot({ folders: [root] }).past.length, 5)
})

test('the story of a job, for the huddle alone: what was asked and the last report', () => {
  const at = NOW - MIN
  const { root, reader } = computer({ runs: [
    { id: 'c1', type: 'x', label: 'one', finished: true, from: NOW - 9 * MIN, at, lines: [says(at, { type: 'text', text: 'on my way, and this line is long enough to look like a report of some kind' }), says(at, use('t', 'SubagentHandback', { message: 'Done. Not tested on a phone.' }))] },
    { id: 'c2', type: 'x', label: 'two', finished: true, from: NOW - 9 * MIN, at, lines: [says(at, { type: 'text', text: 'All of it is done, and here is what I found out on the way there, in one line.' })] },
  ] })
  const s = reader.snapshot({ folders: [root] })
  assert.doesNotMatch(JSON.stringify(s), /secret|Not tested|All of it/) // never in what the page gets
  assert.deepEqual(reader.story('c1'), { asked: 'secret prompt', said: 'Done. Not tested on a phone.' })
  assert.match(reader.story('c2').said, /^All of it is done/)
  assert.equal(reader.story('unknown'), undefined)
})

test('every open repository, for the manager: its tabs, who is at work, and who ended without finishing', () => {
  const other = path.join(temp(), 'other')
  fs.mkdirSync(path.join(other, '.git'), { recursive: true })
  const working = (id, ago) => ({ id, type: 'x', label: id, from: NOW - 25 * MIN, at: NOW - ago, lines: [says(NOW - ago, use('t', 'Bash'))] })
  const quiet = (id, ago, over) => ({ id, type: 'x', label: id, from: NOW - 25 * MIN, at: NOW - ago, ...over })
  const { home, reader } = computer({
    extra: [[12, SID.replace(/a/g, 'b'), other, { status: 'waiting', waitingFor: 'permission prompt' }]],
    head: `${[ended(NOW - 9 * MIN, 'failed', 'failed'), says(NOW - 8 * MIN, use('s', 'TaskStop', { task_id: 'halted' })), ended(NOW - 7 * MIN, 'halted', 'failed'), ended(NOW - 6 * MIN, 'closed', 'killed')].join('\n')}\n`,
    runs: [
      working('silent', 12 * MIN),
      { ...working('asked', MIN), type: 'office-manager' }, // a CEO asks it something: it does not watch itself
      quiet('done', MIN, { finished: true }),
      quiet('failed', 9 * MIN),
      quiet('halted', 8 * MIN), // its tab stopped it on purpose
      quiet('closed', 6 * MIN), // so did somebody
      quiet('vanished', 7 * MIN), // no tool open, and nothing for longer than any answer takes
      quiet('stopped', 7 * MIN, { lines: [line({ type: 'user', timestamp: iso(NOW - 7 * MIN), message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } })] }), // by the owner
      quiet('yesterday', 24 * 60 * MIN),
      quiet('long ago', 31 * MIN),
    ],
  })
  const all = reader.everyone()
  assert.deepEqual(all.map(o => [o.label, o.tabs.map(t => [t.title, t.status, t.waitingFor])]), [['app', [['Build the app', 'busy', '']]], ['other', [['', 'waiting', 'permission prompt']]]])
  assert.deepEqual(all[0].runs.map(r => [r.id, r.state, r.lost ?? false, NOW - r.wroteAt]), [['failed', 'stopped', true, 9 * MIN], ['silent', 'working', false, 12 * MIN], ['vanished', 'stopped', true, 7 * MIN]])
  assert.deepEqual(all[0].runs.map(r => r.inside), [undefined, 'Bash', undefined]) // still in that tool: what a CEO who asks about a delay is told
  assert.doesNotMatch(JSON.stringify(all), /secret/)

  // An agent whose tab was closed and opened again ended with the old one: the owner did that.
  const later = new OfficeReader({ home, alive: () => true, now: () => NOW })
  put(path.join(home, 'sessions', '11.json'), JSON.stringify({ pid: 11, sessionId: SID, cwd: path.join(home, 'work', 'app'), status: 'busy', startedAt: NOW - 1000 }))
  assert.deepEqual(later.everyone()[0].runs.map(r => r.id), ['failed'])
})

test('a question to the manager is no work in the office: no figure, no pay, no folder', () => {
  const asks = (id, at, over) => ({ id, type: 'office-manager', label: 'Why is qa late', from: NOW - 20 * MIN, at, ...over })
  const { root, reader } = computer({ runs: [
    asks('now', NOW - 1000, { lines: [says(NOW - 1000, use('t', 'Bash'))] }),
    asks('answered', NOW - 5000, { finished: true }),
    asks('earlier', NOW - 15 * MIN, { finished: true }),
    { id: 'qa', type: 'qa', label: 'Check', from: NOW - 20 * MIN, at: NOW - 1000, lines: [says(NOW - 1000, use('t', 'Bash'))] },
  ] })
  const s = reader.snapshot({ folders: [root] })
  assert.deepEqual([...s.runs, ...s.past].map(r => r.id), ['qa'])
  assert.doesNotMatch(JSON.stringify(s), /office-manager|Why is qa late/)
  assert.equal(s.unreadable ?? 0, 0)
})

test('the look at everyone leaves the count of unreadable records alone', () => {
  const { home, root, sub } = computer({})
  put(path.join(sub, 'agent-b1.jsonl'), 'a new kind of record\n', NOW)
  let now = NOW
  const reader = new OfficeReader({ home, alive: () => true, now: () => now })
  reader.snapshot({ folders: [root] })
  for (let i = 0; i < 4; i++) {
    now += 5000
    reader.everyone()
  }
  assert.equal(reader.snapshot({ folders: [root] }).unreadable, 1)
})

test('jobs finished today are counted for each kind of agent: not yesterday\'s, not a stopped one, not one still at work', () => {
  const noon = new Date(2026, 11, 26, 12).getTime() // of this computer's own day, wherever the test runs
  const midnight = noon - 12 * 60 * MIN
  const done = (id, type, at, over) => ({ id, type, label: `secret ${id}`, finished: true, from: at - 5 * MIN, at, ...over })
  const { home, root } = computer({
    runs: [
      done('d1', 'fixer', noon - 4000), // just now: its report is still on the way
      done('d2', 'fixer', midnight + 1000), // the first of the day
      done('d3', 'general-purpose', noon - 90 * MIN),
      done('d4', 'fixer', midnight - 1000), // yesterday's last
      done('d5', 'constructor', noon - 60 * MIN), // a name every object already has
      done('d6', 'workflow-subagent', noon - 40 * MIN, { wf: 'wf_1' }),
      { id: 'w1', type: 'fixer', label: 'at work', from: noon - 2 * MIN, at: noon - 1000, lines: [says(noon - 1000, use('t', 'Bash'))] },
      { id: 's1', type: 'qa', label: 'stopped', from: noon - 30 * MIN, at: noon - 20 * MIN },
    ],
  })
  const reader = new OfficeReader({ home, alive: () => true, now: () => noon })
  const s = reader.snapshot({ folders: [root] })
  assert.deepEqual({ ...s.doneToday }, { fixer: 2, 'general-purpose': 1, constructor: 1, 'workflow-subagent': 1 })
  // Counted anew at every look, never added up; and numbers only.
  assert.deepEqual({ ...reader.snapshot({ folders: [root] }).doneToday }, { ...s.doneToday })
  assert.doesNotMatch(JSON.stringify(s.doneToday), /secret/)
  // The next day they are yesterday's.
  const later = new OfficeReader({ home, alive: () => true, now: () => noon + 24 * 60 * MIN })
  assert.deepEqual({ ...later.snapshot({ folders: [root] }).doneToday }, {})
})

/** The notice as Claude Code queues it the moment an agent ends: once for each end, whether its tab is busy or not. */
const queued = (at, id, status = 'completed', operation = 'enqueue') => line({ type: 'queue-operation', operation, timestamp: iso(at), sessionId: SID, content: `<task-notification>\n<task-id>${id}</task-id>\n<status>${status}</status>\n<summary>secret</summary>` })

test('a busy tab is handed the notice later: its agent goes idle at the end itself, and one woken since is at work', () => {
  const at = NOW - 20_000
  const { root, reader } = computer({
    head: `${[queued(at, 'a1', 'failed'), queued(at, 'a2', 'killed'), queued(NOW - MIN, 'a3'), ended(NOW - 1000, 'a3', 'completed')].join('\n')}\n`,
    runs: [
      ...['a1', 'a2'].map(id => ({ id, type: 'x', label: id, from: NOW - 9 * MIN, at, lines: [says(at, use('t', 'Bash'))] })),
      { id: 'a3', type: 'x', label: 'a3', from: NOW - 9 * MIN, at: NOW - 2000, lines: [says(NOW - 2000, use('t', 'Bash'))] },
    ],
  })
  assert.deepEqual(reader.snapshot({ folders: [root] }).runs.map(r => [r.id, r.state, r.lost]), [['a1', 'stopped', true], ['a2', 'stopped', undefined], ['a3', 'working', undefined]])
})

const NOON = new Date(2026, 11, 26, 12).getTime() // of this computer's own day, wherever the test runs
const MIDNIGHT = NOON - 12 * 60 * MIN
const fixer = (id, at, over) => ({ id, type: 'fixer', label: id, finished: true, from: at - 5 * MIN, at, ...over })
/** One tab whose record is `lines`, and its agents. `day()` looks, `read` is every part of the record that was opened. */
function longDay(lines, runs, opts = {}) {
  const c = computer({ runs })
  const main = `${c.sub.slice(0, -'subagents'.length - 1)}.jsonl`
  put(main, `${lines.join('\n')}\n`)
  const reader = new OfficeReader({ home: c.home, alive: () => true, now: () => NOON, ...opts })
  return { ...c, main, reader, day: () => ({ ...reader.snapshot({ folders: [c.root] }).doneToday }) }
}
const filler = (at, kb) => says(at, { type: 'text', text: 'x'.repeat(kb * 1024) })

test('a folder for each finished job, not for each agent: woken again it keeps those it has', () => {
  const { day } = longDay(
    [
      queued(MIDNIGHT - MIN, 'a1'), // yesterday's
      queued(MIDNIGHT + MIN, 'a1'),
      queued(MIDNIGHT + MIN, 'a1', 'completed', 'remove'), // the same notice, taken from the queue
      line({ type: 'attachment', timestamp: iso(MIDNIGHT + 2 * MIN), attachment: { type: 'queued_command', prompt: '<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>' } }), // and handed over
      queued(NOON - 90 * MIN, 'a1'),
      queued(NOON - 60 * MIN, 'a2'),
      ended(NOON - 59 * MIN, 'a2', 'completed'), // the same end once more
      queued(NOON - 30 * MIN, 'a2', 'failed'),
      queued(NOON - 20 * MIN, 'shell-7'), // a command, not an agent
    ],
    [
      fixer('a1', NOON - 1000, { finished: false, lines: [says(NOON - 1000, use('t', 'Bash'))] }), // at work on its next one
      fixer('a2', NOON - 30 * MIN, { type: 'qa' }), // its second job failed
      fixer('a3', NOON - 10 * MIN, { type: 'qa' }), // finished, and its tab recorded no end
      fixer('a4', MIDNIGHT - 10 * MIN, { type: 'qa' }), // yesterday, the same way
    ],
  )
  assert.deepEqual(day(), { fixer: 2, qa: 2 })
  assert.deepEqual(day(), { fixer: 2, qa: 2 })
})

test('the day\'s earlier part of a long record is read after the picture, back to midnight and no further', () => {
  const lines = [
    ...Array.from({ length: 40 }, (_, i) => filler(MIDNIGHT - 60 * MIN + i, 100)), // 4 MB of yesterday
    queued(MIDNIGHT - MIN, 'a1'),
    queued(MIDNIGHT + MIN, 'a1'),
    ...Array.from({ length: 15 }, (_, i) => filler(MIDNIGHT + 10 * MIN + i, 100)),
    queued(MIDNIGHT + 60 * MIN, 'a1'),
    filler(MIDNIGHT + 61 * MIN, 2500), // one line longer than two pieces
    queued(MIDNIGHT + 90 * MIN, 'a1'),
    ...Array.from({ length: 9 }, (_, i) => filler(MIDNIGHT + 95 * MIN + i, 100)),
    queued(NOON - MIN, 'a1'),
  ]
  let ms = 0
  const { day, reader, main } = longDay(lines, [fixer('a1', NOON - MIN)], { tick: () => (ms += 30) })
  const size = fs.statSync(main).size
  const opened = []
  const readSync = fs.readSync
  const openSync = fs.openSync
  let fd
  fs.openSync = (file, ...rest) => ((o => (file === main && (fd = o), o))(openSync(file, ...rest)))
  fs.readSync = (f, buf, offset, length, from) => (f === fd && opened.push([from, length]), readSync(f, buf, offset, length, from))
  try {
    assert.deepEqual(day(), { fixer: 1 }) // the first picture: the end of the record alone
    assert.ok(opened.every(([, length]) => length <= 256 * 1024))
    opened.length = 0
    const back = []
    let looks = 0
    for (let more = true; more; day()) {
      opened.length = 0
      more = reader.catchUp()
      assert.ok(++looks < 20)
      assert.ok(opened.length <= 2, 'a look reads for a short while only')
      back.push(...opened)
    }
    assert.ok(looks > 3)
    assert.deepEqual(day(), { fixer: 4 })
    // Yesterday's part is 4 MB: of that no more than two pieces were opened. And nothing is read a second time.
    assert.ok(Math.min(...back.map(([from]) => from)) > 1.9 * 1024 * 1024, 'it stops at midnight')
    assert.ok(back.reduce((sum, [, length]) => sum + length, 0) < size)
    opened.length = 0
    assert.equal(reader.catchUp(), false)
    assert.deepEqual(opened, [])
  } finally {
    fs.readSync = readSync
    fs.openSync = openSync
  }
})

test('what a record grew by while nobody looked is read back too, to the line it had reached', () => {
  const half = queued(NOON - 50 * MIN, 'a1')
  const { day, reader, main } = longDay([queued(NOON - 60 * MIN, 'a1')], [fixer('a1', NOON - MIN)])
  fs.appendFileSync(main, half.slice(0, 60)) // being written at the first look
  assert.deepEqual(day(), { fixer: 1 })
  assert.equal(reader.catchUp(), false)
  fs.appendFileSync(main, `${half.slice(60)}\n${Array.from({ length: 30 }, (_, i) => filler(NOON - 40 * MIN + i, 100)).join('\n')}\n${queued(NOON - 30 * MIN, 'a1')}\n${filler(NOON - 20 * MIN, 300)}\n${queued(NOON - MIN, 'a1')}\n`)
  assert.deepEqual(day(), { fixer: 2 })
  while (reader.catchUp()) {}
  assert.deepEqual(day(), { fixer: 4 })
})

test('only the tabs of the repository shown are read back', () => {
  const other = 'bbbbbbbb-1111-2222-3333-444444444444'
  const c = computer({ runs: [fixer('a1', NOON - MIN)] })
  const root = path.join(c.home, 'work', 'other')
  put(path.join(c.home, 'sessions', '12.json'), JSON.stringify({ pid: 12, sessionId: other, cwd: root, status: 'busy', startedAt: NOW - 600 * MIN }))
  const file = transcriptFor(c.home, root, other)
  put(file, `${[queued(NOON - 60 * MIN, 'b1'), ...Array.from({ length: 5 }, () => filler(NOON - 30 * MIN, 100))].join('\n')}\n`)
  const reader = new OfficeReader({ home: c.home, alive: () => true, now: () => NOON })
  reader.snapshot({ folders: [c.root] })
  reader.everyone()
  assert.equal(reader.catchUp(), false)
  assert.equal(reader.told.get(file).gaps.length, 1)
  reader.snapshot({ folders: [root] })
  while (reader.catchUp()) {}
  assert.deepEqual([reader.told.get(file).gaps, [...reader.told.get(file).jobs.keys()]], [[], ['b1']])
})

test('a record that cannot be read just now is left for a later look, and hurries nobody', () => {
  const { day, reader, main } = longDay([queued(NOON - 60 * MIN, 'a1'), ...Array.from({ length: 5 }, () => filler(NOON - 30 * MIN, 100)), queued(NOON - MIN, 'a1')], [fixer('a1', NOON - MIN)])
  assert.deepEqual(day(), { fixer: 1 })
  const openSync = fs.openSync
  fs.openSync = (file, ...rest) => {
    if (file === main) throw Object.assign(new Error('locked'), { code: 'EBUSY' })
    return openSync(file, ...rest)
  }
  try {
    assert.equal(reader.catchUp(), false)
  } finally {
    fs.openSync = openSync
  }
  while (reader.catchUp()) {}
  assert.deepEqual(day(), { fixer: 2 })
})

const skill = (at, name, input = {}) => says(at, use('s', 'Skill', { skill: name, args: 'secret words', ...input }))

test('the skills of the repository shown: how many, which changed last, and which an open tab loaded last today', () => {
  const lines = [
    skill(MIDNIGHT + 5 * MIN, 'first'), // far back: found once the record is read back
    ...Array.from({ length: 5 }, (_, i) => filler(MIDNIGHT + 10 * MIN + i, 100)),
    skill(NOON - 9 * MIN, 'superpowers:brainstorming'),
    line({ type: 'user', timestamp: iso(NOON - 5 * MIN), message: { content: '<command-name>/model</command-name> secret' } }), // typed, and no skill
    says(NOON - 4 * MIN, use('x', 'Skill', { skill: 42 }), use('y', 'Bash', { command: 'echo "name":"Skill" secret' })),
  ]
  const { root, reader } = longDay(lines, [])
  const file = name => path.join(root, '.claude', 'skills', name, 'SKILL.md')
  const read = () => reader.snapshot({ folders: [root] }).skills
  assert.deepEqual(read(), { count: 0, changed: undefined, loaded: { name: 'superpowers:brainstorming', at: NOON - 9 * MIN } })
  while (reader.catchUp()) {}
  assert.equal(read().loaded.name, 'superpowers:brainstorming') // an older one never takes its place
  put(file('ship'), 'secret', NOON - 60 * MIN)
  put(file('kit'), 'secret', NOON - 90 * MIN)
  put(path.join(root, '.claude', 'skills', 'notes.md'), 'secret') // no skill
  fs.mkdirSync(path.join(root, '.claude', 'skills', 'empty'))
  const later = new OfficeReader({ home: reader.home, alive: () => true, now: () => NOON })
  const s = later.snapshot({ folders: [root] })
  assert.deepEqual([s.skills.count, s.skills.changed], [2, { name: 'ship', at: NOON - 60 * MIN }])
  assert.doesNotMatch(JSON.stringify(s), /secret/) // names and times: never what is in a skill, or what it was asked to do
})

test('a skill loaded yesterday is not today\'s, and the folder is looked at every ten seconds, not at every look', () => {
  const c = longDay([skill(MIDNIGHT - MIN, 'late')], [])
  let now = NOON
  const reader = new OfficeReader({ home: c.home, alive: () => true, now: () => now })
  const read = () => reader.snapshot({ folders: [c.root] }).skills
  assert.deepEqual(read(), { count: 0, changed: undefined, loaded: undefined })
  put(path.join(c.root, '.claude', 'skills', 'new', 'SKILL.md'), 'x', NOON)
  assert.equal(read().count, 0)
  now += 10_000
  assert.deepEqual(read(), { count: 1, changed: { name: 'new', at: NOON }, loaded: undefined })
  // A window without any repository.
  assert.equal(new OfficeReader({ home: temp(), alive: () => true, now: () => now }).snapshot({ folders: [] }).skills, undefined)
})
