// When the office manager speaks, what it is told and what it costs: free where no judgement is needed, and else one
// call for something new, minutes apart, so many a day, over all windows.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { MAX, Manager, SETTLE, SILENT, keysOf, rulesIn } = require('./manager.js')
const { GAP } = require('./huddle.js')

const NOW = new Date(2026, 11, 26, 12).getTime()
const MIN = 60_000
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'manager-'))
const settle = () => new Promise(r => setImmediate(() => setImmediate(r)))
const tab = (id, status = 'busy', waitingFor = '') => ({ id, title: `Tab ${id}`, status, waitingFor })
const run = (id, over = {}) => ({ id, type: 'qa', label: `job ${id}`, tab: 't1', state: 'working', startedAt: NOW - 30 * MIN, wroteAt: NOW, ...over })
const app = (tabs, runs = []) => [{ key: 'app', label: 'app', tabs, runs }]

/** A window with a manager whose Claude is a stand-in; `after` moves the clock and looks. */
function desk({ dir = temp(), answer = 'app: Tab t1 waits for you.', at = { now: NOW }, rules = () => 'Say what matters.' } = {}) {
  const asked = []
  let told = 0
  const ask = async q => {
    asked.push(q)
    if (answer instanceof Error) throw answer
    return { text: answer, tokensIn: 1500, tokensOut: 300 }
  }
  const manager = new Manager({ dir, ask, rules, now: () => at.now, changed: () => told++ })
  const d = { dir, at, asked, manager, told: () => told }
  d.look = (offices, limit = 60) => manager.look(offices, { limit })
  d.after = (ms, offices, limit) => ((at.now += ms), d.look(offices, limit))
  /** Something new, and the time it has to stand still. */
  d.news = async (offices, limit) => {
    d.after(1000, offices, limit)
    const m = d.after(SETTLE, offices, limit)
    await settle()
    return m
  }
  return d
}
const calm = app([tab('t1')])
const waits = app([tab('t1', 'waiting', 'permission prompt')])

test('what is known without asking: who waits, who did not finish, who is silent, in that order and at once', () => {
  const d = desk()
  const m = d.look(app([tab('t1', 'waiting', 'permission prompt'), tab('t2')], [run('a', { wroteAt: NOW - SILENT }), run('b', { wroteAt: NOW - SILENT + 1 }), run('c', { state: 'stopped', lost: true, wroteAt: NOW - 3 * MIN })]))
  assert.deepEqual(m.facts, [
    { kind: 'waits', repo: 'app', who: 'Tab t1', needs: 'a permission' },
    { kind: 'lost', repo: 'app', who: 'qa', task: 'job c', since: NOW - 3 * MIN },
    { kind: 'silent', repo: 'app', who: 'qa', task: 'job a', since: NOW - SILENT },
  ])
  assert.deepEqual([m.say, m.word, d.asked.length], ['facts', undefined, 0])
  assert.equal(desk().look(calm).say, 'calm')
})

test('opening the tab costs nothing; something new costs one call, once it has stood still', async () => {
  const d = desk()
  d.look(waits)
  assert.equal(d.after(MIN, waits).calling, false) // it was so when the tab was opened
  assert.equal(d.after(1000, calm).calling, false)
  assert.equal(d.after(1000, waits).calling, false) // it may be answered at once
  assert.equal(d.after(SETTLE - 1, waits).calling, false)
  assert.equal(d.after(1, waits).calling, true)
  assert.equal(d.look(waits).calling, true) // and no second one beside it
  await settle()
  const m = d.look(waits)
  assert.deepEqual([m.calling, m.say, m.word, m.calls, m.tokens, m.limit], [false, 'word', { text: 'app: Tab t1 waits for you.', at: d.at.now }, 1, 1800, 60])
  assert.deepEqual([d.asked.length, d.told()], [1, 1])
  assert.deepEqual([d.asked[0].system, d.asked[0].cwd], ['Say what matters.', d.dir])
  assert.match(d.asked[0].input, /^REPOSITORY "app": 0 agents working\n  tab WAITS FOR THE OWNER \(a permission\), title "Tab t1"$/)
})

test('a question answered within seconds costs nothing', async () => {
  const d = desk()
  d.look(calm)
  for (let i = 0; i < 20; i++) {
    d.after(1000, waits)
    d.after(SETTLE - 1000, waits)
    d.after(1000, calm)
  }
  assert.equal(d.asked.length, 0)
})

test('what is news: a wait, a silence, a job not finished, a second agent; not one agent, an end or the passing of time', () => {
  const two = [run('a'), run('b')]
  assert.deepEqual(keysOf(app([tab('t1')], [run('a')]), NOW), [])
  assert.deepEqual(keysOf(app([tab('t1')], two), NOW), ['work:a', 'work:b'])
  assert.deepEqual(keysOf([...app([tab('t1')], [run('a')]), { key: 'x', label: 'x', tabs: [], runs: [run('b')] }], NOW), []) // one each: they cannot be on one job
  assert.deepEqual(keysOf(app([tab('t1', 'waiting')], [run('a', { wroteAt: NOW - SILENT }), run('c', { state: 'stopped', lost: true })]), NOW), ['waits:t1', 'lost:c', 'silent:a'])
  const later = app([tab('t1', 'waiting')], [run('a', { wroteAt: NOW - SILENT })])
  assert.deepEqual(keysOf(later, NOW), keysOf(later, NOW + 20 * MIN))
})

test('the same wait is told once; answered and waiting again it is new', async () => {
  const d = desk()
  d.look(calm)
  await d.news(waits)
  for (let i = 0; i < 10; i++) d.after(GAP, waits)
  assert.equal(d.asked.length, 1)
  d.after(1000, calm)
  await d.news(waits)
  assert.equal(d.asked.length, 2)
})

test('the limits: minutes apart, so many a day, and news that had to wait is not forgotten', async () => {
  const d = desk()
  d.look(calm)
  await d.news(waits)
  const both = app([tab('t1', 'waiting'), tab('t2', 'waiting')])
  await d.news(both)
  assert.equal(d.asked.length, 1) // too soon
  assert.equal(d.look(both).say, 'facts') // told all the same, for nothing
  d.after(GAP, both)
  await settle()
  assert.equal(d.asked.length, 2)
  const three = app([tab('t1', 'waiting'), tab('t2', 'waiting'), tab('t3', 'waiting')])
  d.after(GAP, three, 2)
  assert.equal((await d.news(three, 2)).calling, false)
  assert.equal(d.asked.length, 2) // the day's limit
  assert.equal((await d.news(three, 0)).calling, false) // switched off
  d.at.now = NOW + 24 * 60 * MIN
  assert.equal((await d.news(three, 2)).calling, true)
})

test('two windows: one call, and the other shows the same word', async () => {
  const a = desk()
  const b = desk({ dir: a.dir, at: a.at })
  for (const d of [a, b]) d.look(calm)
  a.at.now += 1000
  for (const d of [a, b]) d.look(waits)
  a.at.now += SETTLE
  assert.deepEqual([a.look(waits).calling, b.look(waits).calling], [true, true])
  await settle()
  assert.deepEqual([a.asked.length, b.asked.length, b.look(waits).word?.text, b.look(waits).say], [1, 0, 'app: Tab t1 waits for you.', 'word'])
  a.at.now += GAP + 1
  b.look(waits)
  await settle()
  assert.equal(b.asked.length, 0) // what the other window asked about is no news here
  // A window opened later reads the last word too.
  assert.equal(desk({ dir: a.dir, at: a.at }).look(waits).word.text, 'app: Tab t1 waits for you.')
})

test('a word is shown only while everything it was about still holds', async () => {
  const d = desk({ answer: 'app: two agents may be on the same job.' })
  d.look(calm)
  const two = app([tab('t1')], [run('a'), run('b')])
  await d.news(two)
  assert.equal(d.look(two).say, 'word')
  const one = d.look(app([tab('t1')], [run('a')]))
  assert.deepEqual([one.say, one.word.text], ['calm', 'app: two agents may be on the same job.']) // still there as the last word
  assert.equal(d.look(app([tab('t1', 'waiting')], [run('a'), run('b')])).say, 'facts') // something it does not mention
})

test('the answer is one short piece of plain text', async () => {
  const d = desk({ answer: `One.\n\n  Two.  ${'x'.repeat(900)}` })
  d.look(calm)
  await d.news(waits)
  const { text } = d.look(waits).word
  assert.ok(text.startsWith('One. Two. x') && text.length === MAX && text.endsWith('…'), text)
})

test('a call that failed is said and counted, and the facts stay', async () => {
  const d = desk({ answer: new Error('Claude gave no answer.') })
  d.look(calm)
  await d.news(waits)
  const m = d.look(waits)
  assert.deepEqual([m.why, m.calls, m.say, m.calling], ['Claude gave no answer.', 1, 'facts', false])
  assert.deepEqual([d.after(GAP, waits).calling, d.asked.length], [false, 1]) // not tried again for the same
  // A window closed in the middle of its call: the dot does not stay green, and the next news is asked about.
  const e = desk()
  e.look(calm)
  fs.writeFileSync(path.join(e.dir, `say-${Math.floor(NOW / GAP)}.json`), JSON.stringify({ at: NOW, about: [] }))
  assert.equal(e.look(calm).calling, true)
  assert.equal(e.after(2 * MIN, calm).calling, false)
  e.after(GAP, calm)
  assert.equal((await e.news(waits)).calling, true)
})

test('without its rules it does not ask: it would ramble', async () => {
  for (const rules of [() => '', () => { throw new Error('ENOENT') }]) {
    const d = desk({ rules })
    d.look(calm)
    await d.news(waits)
    const m = d.look(waits)
    assert.deepEqual([d.asked.length, m.calls, m.calling], [0, 0, false])
    assert.match(m.why, /office-manager\.md/)
  }
  assert.equal(rulesIn('---\nname: x\ntools: Bash\n---\n\nYou manage.\n---\nMore.\n'), 'You manage.\n---\nMore.')
  assert.equal(rulesIn('\uFEFF---\r\nname: x\r\n---\r\nYou manage.\r\n'), 'You manage.')
  assert.equal(rulesIn('---\nname: x\n---\n'), '')
})

test('its own rules on this computer can be read', t => {
  const file = path.join(os.homedir(), '.claude', 'agents', 'office-manager.md')
  if (!fs.existsSync(file)) return t.skip('no office manager on this computer')
  assert.match(rulesIn(fs.readFileSync(file, 'utf8')), /^You manage the office/)
})
