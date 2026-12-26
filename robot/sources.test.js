'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const { Reader, gitStatus, parseTail, pidAlive, readSessions, tabFacts, transcriptFor } = require('./sources.js')

const ID = 'aaaaaaaa-1111-2222-3333-444444444444'
const line = rec => JSON.stringify(rec)
const reply = (usage, over = {}) => line({ type: 'assistant', message: { model: 'claude-opus-5-5', usage }, ...over })

function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'robot-'))
  fs.mkdirSync(path.join(dir, 'sessions'))
  return dir
}
function session(dir, pid, over = {}) {
  const rec = { pid, sessionId: ID, cwd: path.join(dir, 'work'), name: 'work-1a', status: 'idle', startedAt: 5, updatedAt: 7, statusUpdatedAt: 9, messagingSocketPath: '\\\\.\\pipe\\secret', bridgeSessionId: 'b-1', ...over }
  fs.writeFileSync(path.join(dir, 'sessions', `${pid}.json`), JSON.stringify(rec))
}
function transcript(dir, cwd, id, lines) {
  const file = transcriptFor(dir, cwd, id)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, lines.join('\n') + '\n')
  return file
}

test('the liveness check sends signal 0 and nothing else', () => {
  const real = process.kill
  const calls = []
  process.kill = (...args) => {
    calls.push(args)
    return true
  }
  try {
    assert.equal(pidAlive(4242), true)
    process.kill = (...args) => {
      calls.push(args)
      throw Object.assign(new Error('gone'), { code: 'ESRCH' })
    }
    assert.equal(pidAlive(4243), false)
    process.kill = () => {
      throw Object.assign(new Error('not yours'), { code: 'EPERM' })
    }
    assert.equal(pidAlive(4244), true)
  } finally {
    process.kill = real
  }
  assert.deepEqual(calls, [[4242, 0], [4243, 0]])
  // And no other call to it anywhere in what the tab loads.
  for (const file of ['sources.js', 'model.js', 'panel.js']) {
    const found = fs.readFileSync(path.join(__dirname, file), 'utf8').match(/process\.kill\([^)]*\)/g) ?? []
    assert.deepEqual(found, file === 'sources.js' ? ['process.kill(pid, 0)'] : [], file)
  }
})

test('sessions: whitelisted fields of live, well-formed records only', () => {
  const dir = home()
  session(dir, 101, { status: 'waiting' })
  session(dir, 102) // its process is gone
  session(dir, 103, { sessionId: '..\\..\\elsewhere' })
  session(dir, 104, { cwd: 42 })
  session(dir, 106, { spare: true }) // started ahead of the next tab: not a tab
  fs.writeFileSync(path.join(dir, 'sessions', 'junk.json'), '{ not json')
  fs.writeFileSync(path.join(dir, 'sessions', '105.key'), 'secret')
  const got = readSessions(dir, pid => pid !== 102)
  assert.deepEqual(got, [{ id: ID, cwd: path.join(dir, 'work'), name: 'work-1a', status: 'waiting', waitingFor: '', last: 9, startedAt: 5 }])
  assert.deepEqual(readSessions(path.join(dir, 'missing')), [])
})

test('sessions: why a tab waits is kept only while it waits; spare counts only when exactly true', () => {
  const dir = home()
  session(dir, 201, { status: 'waiting', waitingFor: 'permission prompt' })
  session(dir, 202, { status: 'idle', waitingFor: 'permission prompt' }) // left over: not waiting any more
  session(dir, 203, { status: 'waiting', waitingFor: { odd: 1 } })
  session(dir, 204, { status: 'waiting', waitingFor: 'x'.repeat(100), spare: 'true' })
  const got = readSessions(dir, () => true).map(s => `${s.status}|${s.waitingFor}`).sort()
  assert.deepEqual(got, ['idle|', 'waiting|', 'waiting|permission prompt', `waiting|${'x'.repeat(40)}`].sort())
})

test('a transcript tail: context of the last main-thread reply, the title, the model', () => {
  const text = [
    'ragment of a line cut by the tail"}',
    reply({ input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: 3 }),
    line({ type: 'ai-title', aiTitle: 'Old   title' }),
    reply({ input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 30, output_tokens: 999 }),
    line({ type: 'ai-title', aiTitle: 'Robot  dashboard\nOverview' }),
    reply({ input_tokens: 5000, cache_read_input_tokens: 5000 }, { isSidechain: true }),
    reply({ input_tokens: 7 }, { message: { model: '<synthetic>' } }), // no usage: not a reading
    line({ type: 'user', message: { content: 'a "type":"assistant" in a prompt is not a reply' } }),
    '',
  ].join('\n')
  assert.deepEqual(parseTail(text, true), { title: 'Robot dashboard Overview', ctx: 60, model: 'claude-opus-5-5' })
  // What the person typed never stands in for a title: no message text reaches the page.
  assert.deepEqual(parseTail(line({ type: 'last-prompt', lastPrompt: 'fix the bars' }), false), { title: undefined, ctx: undefined, model: undefined })
  assert.deepEqual(parseTail('', false), { title: undefined, ctx: undefined, model: undefined })
})

test('tab facts: read once per size, and a tail with no reply keeps the last reading', () => {
  const dir = home()
  const file = transcript(dir, 'C:\\work\\proj', ID, [line({ type: 'ai-title', aiTitle: 'Kept' }), reply({ input_tokens: 100, cache_read_input_tokens: 900 })])
  assert.equal(path.basename(path.dirname(file)), 'C--work-proj')
  assert.deepEqual(tabFacts(file), { title: 'Kept', ctx: 1000, model: 'claude-opus-5-5' })
  fs.appendFileSync(file, line({ type: 'user', message: { content: 'x'.repeat(300 * 1024) } }) + '\n')
  assert.deepEqual(tabFacts(file), { title: 'Kept', ctx: 1000, model: 'claude-opus-5-5' })
  fs.appendFileSync(file, reply({ input_tokens: 2000 }) + '\n')
  assert.equal(tabFacts(file).ctx, 2000)
  assert.deepEqual(tabFacts(path.join(dir, 'missing.jsonl')), {})
})

// A fake git: answers by the sub-command, in the pieces given, and counts its calls.
function fakeGit(answers) {
  const calls = []
  const run = (args, onChunk, done) => {
    calls.push(args)
    const answer = answers[args[2] === 'rev-parse' ? 'top' : 'status'](args[1])
    if (answer.error) return done(answer.error)
    for (const piece of answer.out) onChunk(piece)
    done()
  }
  return { run, calls }
}

test('git status: counts as it streams, across chunk borders and renames', async () => {
  const pieces = ['## main...origin/main [ahead 2, behind 1]\0M  a.txt\0 M b.t', 'xt\0?? c.txt\0R  new.txt\0old.txt\0A', 'M d.txt\0']
  const got = await gitStatus('/r', fakeGit({ status: () => ({ out: pieces }) }).run)
  assert.deepEqual(got, { branch: 'main', ahead: 2, behind: 1, total: 5, staged: 3, fresh: 1 })
  const unborn = await gitStatus('/r', fakeGit({ status: () => ({ out: ['## No commits yet on main\0A  x\0'] }) }).run)
  assert.deepEqual(unborn, { branch: 'main', ahead: 0, behind: 0, total: 1, staged: 1, fresh: 0 })
  assert.deepEqual(await gitStatus('/r', fakeGit({ status: () => ({ error: 'not a git repository' }) }).run), { error: 'not a git repository' })
})

test('git status against a real repository', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'robot-git-'))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' })
  try {
    git('init', '-q', '-b', 'main')
  } catch {
    return t.skip('git is not installed')
  }
  fs.writeFileSync(path.join(dir, 'staged.txt'), 'a')
  fs.writeFileSync(path.join(dir, 'new one.txt'), 'b')
  fs.mkdirSync(path.join(dir, 'sub'))
  fs.writeFileSync(path.join(dir, 'sub', 'deep.txt'), 'c')
  git('add', 'staged.txt')
  assert.deepEqual(await gitStatus(dir), { branch: 'main', ahead: 0, behind: 0, total: 3, staged: 1, fresh: 2 })
  assert.match((await gitStatus(path.join(dir, 'nowhere'))).error, /./)
})

test('the reader: one status per repository, re-read after 30 s, no process at all for the status bar', async () => {
  const dir = home()
  const cwd = path.join(dir, 'work')
  session(dir, 101, { status: 'busy' })
  session(dir, 106, { sessionId: 'bbbbbbbb-1111-2222-3333-444444444444', cwd: path.join(cwd, 'sub') })
  session(dir, 107, { sessionId: 'cccccccc-1111-2222-3333-444444444444', cwd: path.join(dir, 'loose'), status: 'waiting', waitingFor: 'input needed' })
  transcript(dir, cwd, ID, [line({ type: 'ai-title', aiTitle: 'Main tab' }), reply({ input_tokens: 400_000 })])
  const git = fakeGit({
    top: at => (at.startsWith(cwd) ? { out: [`${cwd}\n`] } : { error: 'not a git repository' }),
    status: () => ({ out: ['## away-gate\0 M a\0?? b\0'] }),
  })
  let now = 1_000_000
  const quiet = new Reader({ home: dir, alive: () => true, run: git.run, now: () => now })
  const first = await quiet.snapshot({ git: false })
  assert.equal(git.calls.length, 0)
  assert.deepEqual(first.repos, [])
  assert.deepEqual(first.tabs.map(t => t.repo).sort(), ['loose', 'sub', 'work'])

  const full = await quiet.snapshot()
  assert.equal(git.calls.filter(a => a[2] === 'status').length, 1) // two tabs, one repository
  assert.equal(git.calls.filter(a => a[2] === 'rev-parse').length, 3)
  assert.equal(full.repos.length, 1)
  assert.deepEqual({ ...full.repos[0], root: 0 }, { root: 0, label: 'work', branch: 'away-gate', ahead: 0, behind: 0, total: 2, staged: 0, fresh: 1 })
  const main = full.tabs.find(t => t.id === ID)
  assert.deepEqual([main.title, main.ctx, main.status, main.repo, main.root], ['Main tab', 400_000, 'busy', 'work', full.repos[0].root])
  assert.equal(full.tabs.find(t => t.repo === 'loose').root, undefined)
  assert.deepEqual(full.tabs.map(t => t.waitingFor).sort(), ['', '', 'input needed'])
  assert.ok(!JSON.stringify(full).includes('secret'))

  now += 29_000
  await quiet.snapshot()
  assert.equal(git.calls.length, 4)
  // The status bar's read carries no repositories at all, however fresh the tab's last read: a count of
  // unknown age would ring the bell in one window and not in another, and keep ringing after a clean-up.
  const bar = await quiet.snapshot({ git: false })
  assert.deepEqual(bar.repos, [])
  assert.equal(bar.tabs.length, 3)
  assert.equal(git.calls.length, 4)
  now += 1_000
  await quiet.snapshot()
  assert.equal(git.calls.filter(a => a[2] === 'status').length, 2)
})

test('the short calls this extension makes itself are not tabs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'))
  fs.mkdirSync(path.join(dir, 'sessions'))
  const rec = (pid, cwd) => fs.writeFileSync(path.join(dir, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: `00000000-0000-4000-8000-0000000000${pid}`, cwd, status: 'busy', startedAt: 1 }))
  rec(11, path.join(dir, 'work'))
  rec(12, path.join(dir, 'usage-meter', 'huddles'))
  rec(13, path.join(dir, 'usage-meter', 'manager'))
  assert.deepEqual(readSessions(dir, () => true).map(s => s.cwd), [path.join(dir, 'work')])
})

test('a session file caught while it is being written keeps its last good reading; a deleted one is gone', () => {
  const dir = home()
  session(dir, 21, { status: 'busy' })
  const file = path.join(dir, 'sessions', '21.json')
  assert.equal(readSessions(dir, () => true)[0].status, 'busy')
  for (const half of ['', '{"pid":21,"sess']) {
    fs.writeFileSync(file, half)
    assert.deepEqual(readSessions(dir, () => true).map(s => s.status), ['busy'])
  }
  session(dir, 21, { status: 'waiting' })
  assert.equal(readSessions(dir, () => true)[0].status, 'waiting')
  fs.unlinkSync(file)
  assert.deepEqual(readSessions(dir, () => true), [])
  fs.writeFileSync(file, '') // a new file of that name knows nothing of the old one
  assert.deepEqual(readSessions(dir, () => true), [])
})
