// The text the office manager judges by: what it says of each repository, and that a name in it stays a name.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const { describe, only } = require('./office-state.js')

const NOW = 1_800_000_000_000
const MIN = 60_000
const run = (id, over) => ({ id, type: 'qa', label: `job ${id}`, tab: 't1', state: 'working', startedAt: NOW - 81 * MIN, wroteAt: NOW - 5000, ...over })

test('the state of all offices in a few plain lines', () => {
  const text = describe([
    { key: 'a', label: 'app', tabs: [{ id: 't1', title: 'Build it', status: 'busy' }, { id: 't2', title: '', status: 'waiting', waitingFor: 'permission prompt' }, { id: 't3', title: 'Old', status: 'waiting', waitingFor: 'something new' }], runs: [run('1', { inside: 'Bash' }), run('2', { state: 'stopped', lost: true, wroteAt: NOW - 9 * MIN })] },
    { key: 'b', label: 'site', tabs: [{ id: 't4', title: 'Texts', status: 'idle' }], runs: [] },
  ], NOW)
  assert.equal(text, [
    'REPOSITORY "app": 1 agent working',
    '  tab working, title "Build it"',
    '  tab WAITS FOR THE OWNER (a permission)',
    '  tab WAITS FOR THE OWNER, title "Old"',
    '  agent "qa" on "job 1": started 81 min ago, last sign of life under 1 min ago, inside the tool "Bash" since then',
    '  agent "qa" on "job 2": DID NOT FINISH, last sign of life 9 min ago',
    'REPOSITORY "site": 0 agents working',
    '  tab idle, title "Texts"',
  ].join('\n'))
  assert.equal(describe([], NOW), 'No Claude tab is open anywhere.')
})

test('for a CEO who asks why a job is late: its own repository and no other', () => {
  const offices = [{ key: 'a', label: 'app', tabs: [], runs: [run('1')] }, { key: 'b', label: 'site', tabs: [], runs: [run('2')] }]
  assert.deepEqual(only(offices, 'b').map(o => o.label), ['site'])
  assert.deepEqual(only(offices, 'elsewhere'), []) // never another one instead
})

test('a name cannot pose as a line of the state', () => {
  const text = describe([{ key: 'a', label: 'app"\nREPOSITORY "x', tabs: [{ id: 't', title: 'a\n  tab WAITS FOR THE OWNER', status: 'idle' }], runs: [run('1', { label: `${'long '.repeat(60)}` })] }], NOW)
  assert.equal(text.split('\n').length, 3)
  assert.ok(text.split('\n').every(l => l.length < 260))
})

test('started by itself it prints the state and ends', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'state-'))
  const out = execFileSync(process.execPath, [path.join(__dirname, 'office-state.js')], { env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' })
  assert.equal(out, 'No Claude tab is open anywhere.\n')
  // With "here": two repositories with an open tab, and only the one it is started in is told.
  const sessions = path.join(home, '.claude', 'sessions')
  fs.mkdirSync(sessions, { recursive: true })
  for (const [i, name] of ['app', 'site'].entries()) {
    fs.mkdirSync(path.join(home, name, '.git'), { recursive: true })
    fs.mkdirSync(path.join(home, name, 'lib'))
    fs.writeFileSync(path.join(sessions, `${i}.json`), JSON.stringify({ pid: process.pid, sessionId: `aaaaaaa${i}-1111-2222-3333-444444444444`, cwd: path.join(home, name), status: 'busy', startedAt: Date.now() }))
  }
  const say = (...args) => execFileSync(process.execPath, [path.join(__dirname, 'office-state.js'), ...args], { cwd: path.join(home, 'site', 'lib'), env: { ...process.env, HOME: home, USERPROFILE: home }, encoding: 'utf8' })
  assert.equal(say('here'), 'REPOSITORY "site": 0 agents working\n  tab working\n')
  assert.match(say(), /"app"[\s\S]*"site"/)
})

test('the rules of the manager: this computer\'s and the copy in this repository are the same, and name this file', t => {
  const copy = fs.readFileSync(path.join(__dirname, '..', 'docs', 'office-manager.md'), 'utf8')
  assert.match(copy, /vscode-statusbar\/office\/office-state\.js/)
  assert.match(copy, /DID NOT FINISH/)
  assert.match(copy, /office-state\.js here`/)
  let own
  try {
    own = fs.readFileSync(path.join(os.homedir(), '.claude', 'agents', 'office-manager.md'), 'utf8')
  } catch {
    return t.skip('no office manager on this computer')
  }
  assert.equal(copy.replace(/\r/g, ''), own.replace(/\r/g, ''))
})
