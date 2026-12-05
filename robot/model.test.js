'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { buildRobot, ctxLevel, modelLabel, statusText } = require('./model.js')

const tab = (id, over = {}) => ({ id, name: `name-${id}`, title: `Tab ${id}`, repo: 'proj', root: '/r/proj', status: 'idle', ctx: 90_000, model: 'claude-opus-5-5', last: 1000, ...over })
const repo = (label, over = {}) => ({ root: `/r/${label}`, label, branch: 'main', ahead: 0, behind: 0, total: 0, staged: 0, fresh: 0, ...over })

test('the context marks: amber from 300k, red from 500k, nothing without a reading', () => {
  assert.equal(ctxLevel(299_999), 'ok')
  assert.equal(ctxLevel(300_000), 'warn')
  assert.equal(ctxLevel(499_999), 'warn')
  assert.equal(ctxLevel(500_000), 'bad')
  assert.equal(ctxLevel(null), 'none')
  assert.equal(ctxLevel(undefined), 'none')
})

test('model ids read as names', () => {
  assert.equal(modelLabel('claude-opus-5-5'), 'Opus 5.5')
  assert.equal(modelLabel('claude-haiku-5-5-20261001'), 'Haiku 5.5')
  assert.equal(modelLabel('claude-3-5-sonnet-20241022'), 'Sonnet 3.5')
  assert.equal(modelLabel('claude-opus-5'), 'Opus 5')
  assert.equal(modelLabel(undefined), '')
})

test('tabs: waiting first, then working, then the fullest; the gauge is full at the red mark', () => {
  const m = buildRobot({
    tabs: [tab('idle-small'), tab('idle-big', { ctx: 400_000 }), tab('busy', { status: 'busy', ctx: 10_000 }), tab('wait', { status: 'waiting', ctx: null }), tab('odd', { status: 'something-new', ctx: 250_000 })],
    repos: [repo('proj', { branch: 'feature' })],
  })
  assert.deepEqual(m.tabs.map(t => t.id), ['wait', 'busy', 'idle-big', 'odd', 'idle-small'])
  const big = m.tabs[2]
  assert.equal(big.fill, 0.8)
  assert.equal(big.level, 'warn')
  assert.equal(big.branch, 'feature')
  assert.equal(big.model, 'Opus 5.5')
  assert.equal(m.tabs[0].ctx, null)
  assert.equal(m.tabs[0].fill, 0)
  assert.equal(m.tabs[3].status, 'idle') // a status this version does not know is not shown as working
  assert.equal(buildRobot({ tabs: [tab('over', { ctx: 900_000 })] }).tabs[0].fill, 1)
  assert.deepEqual(m.numbers.fullest, { ctx: 400_000, title: 'Tab idle-big', level: 'warn' })
  assert.equal(m.numbers.open, 5)
  assert.equal(m.numbers.working, 1)
  assert.equal(m.numbers.waiting, 1)
})

test('needs you: most serious first, whole counts, capped at five', () => {
  const m = buildRobot({
    tabs: [tab('w', { status: 'waiting', title: 'Asks a question' }), tab('full', { ctx: 520_000, title: 'Long running tab' }), tab('usual', { ctx: 320_000 })],
    repos: [
      repo('branchy', { branch: 'feature', total: 700, staged: 700 }),
      repo('proj', { total: 82_766, staged: 82_766 }),
      repo('odd', { error: 'not a git repository' }),
      repo('small', { total: 3, staged: 1, fresh: 1 }),
    ],
    errors: ['sessions: EACCES'],
  })
  assert.deepEqual(m.needs.map(n => `${n.level} ${n.text}`), [
    'act Waiting: Asks a question',
    'act proj: 82,766 files staged on main',
    'act Tab almost full (520k): Long running tab',
    'look branchy: 700 files staged',
    'look odd: git failed (not a git repository)',
  ])
  assert.equal(m.needsTotal, 6)
  assert.equal(m.acts, 3)
  // Totals come from whole counts, and a repository git cannot read adds nothing.
  assert.equal(m.numbers.files, 82_766 + 700 + 3)
  assert.equal(m.numbers.staged, 82_766 + 700 + 1)
  assert.equal(m.numbers.dirtyRepos, 3)
  const small = m.repos.find(r => r.label === 'small')
  assert.deepEqual([small.staged, small.fresh, small.changed], [1, 1, 1])
  assert.equal(m.repos[0].label, 'proj') // most files first
})

test('why a tab waits: two known words are named, anything else keeps the plain line and is never shown', () => {
  const m = buildRobot({
    tabs: [
      tab('p', { status: 'waiting', waitingFor: 'permission prompt', title: 'Wants to run' }),
      tab('q', { status: 'waiting', waitingFor: 'input needed', title: 'Asks' }),
      tab('u', { status: 'waiting', waitingFor: 'goal proposal <b>', title: 'Unknown' }),
      tab('o', { status: 'waiting', waitingFor: 'toString', title: 'Inherited' }),
      tab('n', { status: 'waiting', waitingFor: 42, title: 'Odd' }),
      tab('i', { status: 'idle', waitingFor: 'permission prompt', title: 'Done' }),
    ],
  })
  assert.deepEqual(m.needs.map(n => n.text), ['Waiting (permission prompt): Wants to run', 'Waiting (question): Asks', 'Waiting: Unknown', 'Waiting: Inherited', 'Waiting: Odd'])
  assert.match(m.needs[0].hint, /allow or deny/)
  assert.match(m.needs[1].hint, /question/)
  assert.match(m.needs[2].hint, /usually means a permission prompt or a question/)
  const why = Object.fromEntries(m.tabs.map(t => [t.id, t.why]))
  assert.deepEqual(why, { p: 'permission prompt', q: 'question', u: '', o: '', n: '', i: '' })
  assert.doesNotMatch(JSON.stringify(m), /goal proposal|<b>/)
  assert.match(statusText(m).tooltip, /● Waiting \(permission prompt\): Wants to run/)
})

test('all clear: a long but ordinary tab and a few staged files ask for nothing', () => {
  const m = buildRobot({ tabs: [tab('a', { ctx: 320_000 }), tab('b', { status: 'busy' })], repos: [repo('proj', { total: 12, staged: 12 })] })
  assert.equal(m.needsTotal, 0)
  assert.deepEqual(m.needs, [])
  assert.equal(buildRobot().numbers.fullest, null)
  assert.equal(buildRobot().numbers.open, 0)
})

test('the status bar item: working of open, a bell only when something wants action', () => {
  const calm = statusText(buildRobot({ tabs: [tab('a', { status: 'busy' }), tab('b')] }))
  assert.equal(calm.text, '$(hubot) 1/2')
  assert.equal(calm.level, 'ok')
  const look = statusText(buildRobot({ tabs: [tab('a')], repos: [repo('odd', { error: 'x' })] }))
  assert.equal(look.text, '$(hubot) 0/1')
  assert.equal(look.level, 'look')
  const act = statusText(buildRobot({ tabs: [tab('a', { status: 'waiting', title: 'Asks' }), tab('b', { ctx: 600_000 })] }))
  assert.equal(act.text, '$(hubot) 0/2 $(bell) 2')
  assert.equal(act.level, 'act')
  assert.match(act.tooltip, /Claude tabs: 0 working, 1 waiting, 2 open/)
  assert.match(act.tooltip, /● Waiting: Asks/)
  assert.match(act.tooltip, /Fullest tab: 600k tokens/)
})
