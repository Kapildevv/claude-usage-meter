// What a huddle costs and when it may be asked: one call for a set of jobs, never more than the day allows.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { FRESH, GAP, Huddle, MATERIAL, environment, findClaude, gapsOf, material } = require('./huddle.js')

const NOW = new Date(2026, 11, 26, 12).getTime()
const MIN = 60_000
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'huddle-'))
const job = (id, over = {}) => ({ id, type: 'qa', label: `job ${id}`, state: 'done', startedAt: NOW - 9 * MIN, endedAt: NOW - MIN, ...over })
const set = (over, n = 2) => ({ tab: 'tab:t1', over, jobs: Array.from({ length: n }, (_, i) => job(`a${i}`)) })
const story = id => ({ asked: `Please do ${id}`, said: `I did ${id}` })
const settle = () => new Promise(r => setImmediate(() => setImmediate(r)))

/** A huddle whose Claude is a stand-in that counts how often it is asked. */
function room({ dir = temp(), answer = '- qa: the login was not tested', at = { now: NOW } } = {}) {
  const asked = []
  const ask = async q => {
    asked.push(q)
    if (answer instanceof Error) throw answer
    return { text: answer, tokensIn: 3000, tokensOut: 100 }
  }
  let told = 0
  const huddle = new Huddle({ dir, ask, now: () => at.now, changed: () => told++ })
  return { dir, at, asked, huddle, told: () => told, look: (s, limit = 20) => huddle.look(s, { limit, story }) }
}

test('one call for a set of jobs, and the answer is kept', async () => {
  const r = room()
  const s = set(NOW - 11_000)
  assert.equal(r.look(s).state, 'thinking')
  assert.equal(r.look(s).state, 'thinking')
  await settle()
  assert.deepEqual(r.look(s), { state: 'done', gaps: ['qa: the login was not tested'], calls: 1, tokens: 3100, limit: 20 })
  assert.deepEqual([r.asked.length, r.told()], [1, 1])
  assert.match(r.asked[0].input, /Please do a0[\s\S]*I did a0[\s\S]*Please do a1/)
  assert.ok(r.asked[0].system.length > 200)
  // A second window, or the tab opened again tomorrow, reads the same answer.
  const later = room({ dir: r.dir, at: { now: NOW + 24 * 60 * MIN } })
  assert.deepEqual([later.look(s).gaps, later.look(s).calls, later.asked.length], [['qa: the login was not tested'], 0, 0])
})

test('two windows open: only one of them asks, the other waits for the same answer', async () => {
  const a = room()
  const b = room({ dir: a.dir })
  const s = set(NOW - 11_000)
  assert.deepEqual([a.look(s).state, b.look(s).state], ['thinking', 'thinking'])
  await settle()
  assert.deepEqual([a.asked.length, b.asked.length, b.look(s).state], [1, 0, 'done'])
})

test('no call: nothing to look back on, switched off, still reporting, long ago', () => {
  const r = room()
  assert.equal(r.look(undefined), undefined)
  assert.equal(r.look(set(NOW - 11_000), 0).state, 'off')
  assert.equal(r.look(set(NOW - 3000)).state, 'early')
  assert.equal(r.look(set(NOW - FRESH - 1)).state, 'old')
  assert.equal(r.asked.length, 0)
})

test('the limits: some minutes apart, and so many a day', async () => {
  const r = room()
  r.look(set(NOW - 11_000))
  await settle()
  r.at.now = NOW + MIN
  const second = set(NOW + MIN - 11_000)
  assert.equal(r.look(second).state, 'soon')
  r.at.now = NOW + GAP + 1
  assert.equal(r.look(second, 1).state, 'limit')
  assert.equal(r.look(second).state, 'thinking') // its turn came
  await settle()
  assert.equal(r.look(second).calls, 2)
  r.at.now = NOW + 24 * 60 * MIN // the next day starts at nought
  assert.equal(r.look(set(r.at.now - 11_000), 1).state, 'thinking')
  assert.equal(r.asked.length, 3)
})

test('a call that failed is said, counted, and not tried again', async () => {
  const r = room({ answer: new Error('The claude command was not found.') })
  const s = set(NOW - 11_000)
  r.look(s)
  await settle()
  for (let i = 0; i < 3; i++) assert.deepEqual([r.look(s).state, r.look(s).why, r.look(s).calls], ['failed', 'The claude command was not found.', 1])
  assert.equal(r.asked.length, 1)
  // A window closed in the middle of a call leaves its mark behind: no answer will come.
  const b = room()
  fs.writeFileSync(path.join(b.dir, `t1-${NOW - 11_000}.json`), JSON.stringify({ at: NOW - 5 * MIN }))
  assert.equal(b.look(s).state, 'failed')
})

test('what is sent: every job of a small set, within a fixed size however long the reports are', () => {
  const long = () => ({ asked: 'A'.repeat(9000), said: `first ${'B'.repeat(40_000)} last` })
  for (const n of [2, 3, 12, 60]) {
    const text = material(set(NOW, n), long)
    assert.ok(text.length <= MATERIAL + 500, `${n}: ${text.length}`)
    assert.ok(text.includes('first ') && text.includes(' last'))
  }
  const jobs = [job('a1'), job('a2', { state: 'stopped', type: 'fixer' }), ...Array.from({ length: 20 }, (_, i) => job(`b${i}`, { endedAt: NOW - 1000 }))]
  const text = material({ jobs }, id => (id === 'a2' ? undefined : story(id)))
  assert.match(text, /fixer[^\n]*did not finish/) // the unfinished ones are always in it
  assert.match(text, /22 jobs[^\n]*12 of them/)
})

test('the answer: a few short lines as plain text, and none when there is nothing', () => {
  assert.deepEqual(gapsOf('- a\n\n* b\n1. c\n- d\n- e'), ['a', 'b', 'c', 'd'])
  assert.deepEqual(gapsOf('No gaps seen.'), [])
  assert.equal(gapsOf(`- ${'x'.repeat(900)}`)[0].length, 240)
})

test('the claude command: only from absolute folders of the PATH or the places given', () => {
  const dir = temp()
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude'
  fs.writeFileSync(path.join(dir, name), '')
  assert.equal(findClaude({ PATH: ['.', '', 'bin', dir].join(path.delimiter) }, []), path.join(dir, name))
  assert.equal(findClaude({ Path: '' }, [path.join(dir, name)]), path.join(dir, name))
  assert.equal(findClaude({ PATH: '.' }, [path.join(dir, 'gone')]), undefined)
  assert.deepEqual(environment({ PATH: 'x', VSCODE_PID: '1', ELECTRON_RUN_AS_NODE: '1', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: 'y' }), { PATH: 'x', CLAUDE_CONFIG_DIR: 'y' })
})

test('a file cut off by a crash does not stop the questions for good', async () => {
  const r = room()
  const s = set(NOW - 11_000)
  const broken = path.join(r.dir, `t1-${NOW - 11_000}.json`)
  fs.writeFileSync(broken, '')
  fs.utimesSync(broken, new Date(NOW - 6000), new Date(NOW - 6000))
  assert.equal(r.look(s).state, 'thinking') // another window may be writing it
  r.at.now = NOW + GAP
  assert.equal(r.look(s).state, 'failed')
  assert.equal(r.look(set(NOW + GAP - 11_000)).state, 'thinking') // the next set is asked about
  await settle()
  assert.equal(r.asked.length, 1)
})
