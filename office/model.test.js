'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { BREAK, HUDDLE, MAX_STAFF, MEET, NEWS, PAY, buildOffice } = require('./model.js')

const NOW = 1_800_000_000_000
const MIN = 60_000
const agent = (name, over = {}) => ({ name, about: `${name} does things`, lead: false, ...over })
const tab = (id, over = {}) => ({ id, title: `Tab ${id}`, status: 'busy', startedAt: NOW - 100 * MIN, ...over })
const run = (id, type, over = {}) => ({ id, type, label: `job ${id}`, tab: 't1', state: 'working', startedAt: NOW - 5 * MIN, wroteAt: NOW - 1000, tool: 'Bash', messages: [], ...over })
const snap = over => ({ repo: { key: 'k', label: 'app' }, repos: [], roster: [], tabs: [tab('t1')], runs: [], lastJobs: {}, now: NOW, ...over })
const office = (over, memory = {}) => buildOffice(snap(over), memory)
const at = (m, key) => m.figures.find(f => f.key === key)

const ago = (id, type, from, to, over) => run(id, type, { state: 'done', startedAt: NOW - from, endedAt: NOW - to, ...over })

const resting = f => f.state === 'idle' && (f.place === 'desk' || f.place === 'cafe')
/** Everyone named is done with a job and waits: somebody who got one in the same moment is still at work. */
const waiting = names => ({ past: names.map((n, i) => ago(`w${i}`, n, 30 * MIN, 20 * MIN)), runs: [run('long', 'general-purpose', { startedAt: NOW - 30 * MIN })] })
const away = (m, name) => m.away[m.plates.indexOf(name)]

test('own agents: at work at their desk, or away; the empty desk still knows whose it is', () => {
  const m = office({ roster: [agent('fixer'), agent('qa')], runs: [run('a1', 'fixer')], lastJobs: { qa: { label: 'Checked it', at: NOW - 60 * MIN } } })
  assert.deepEqual([at(m, 'staff:fixer').place, at(m, 'staff:fixer').state, at(m, 'staff:fixer').task], ['desk', 'working', 'job a1'])
  assert.equal(at(m, 'staff:qa'), undefined)
  assert.deepEqual(m.plates.slice(0, 3), ['fixer', 'qa', ''])
  assert.deepEqual(m.away.slice(0, 3), [null, { name: 'qa', about: 'qa does things', last: { label: 'Checked it', at: NOW - 60 * MIN } }, null])
  assert.deepEqual([m.counts.working, m.counts.idle, m.counts.away, m.counts.waiting], [1, 0, 1, 0])
  assert.deepEqual(m.working.map(w => [w.name, w.task, w.tool]), [['fixer', 'job a1', 'Bash']])
})

test('the CEO office: one CEO however many tabs are open, amber while any of them waits', () => {
  const m = office({ roster: [agent('ceo', { lead: true }), agent('qa')], tabs: [tab('t1', { role: 'ceo', status: 'waiting', waitingFor: 'permission prompt' })] })
  assert.deepEqual([at(m, 'ceo').name, at(m, 'ceo').place, at(m, 'ceo').state], ['ceo', 'ceo', 'waiting'])
  assert.equal(at(m, 'staff:ceo'), undefined) // the tab is the ceo: not drawn twice
  assert.equal(m.counts.waiting, 1)
  const ceos = (...status) => {
    const o = office({ tabs: status.map((x, i) => tab(`t${i}`, { status: x })) })
    assert.equal(o.counts.working, 0) // tabs are not counted as agents
    assert.equal(o.counts.tabs, status.length)
    return o.figures.filter(f => f.kind === 'tab').map(f => [f.name, f.state, f.seat])
  }
  assert.deepEqual(ceos('idle', 'busy'), [['CEO', 'working', 0]])
  assert.deepEqual(ceos('idle', 'idle'), [['CEO', 'idle', 0]])
  assert.deepEqual(ceos('busy', 'idle', 'waiting'), [['CEO', 'waiting', 0]])
  // Which tab waits, and for what, is still told: those that wait first.
  const which = office({ tabs: [tab('t1'), tab('t2', { status: 'waiting', waitingFor: 'input needed' }), tab('t3', { role: 'ceo', status: 'waiting' })] })
  assert.deepEqual(at(which, 'ceo').tabs, [{ task: 'Tab t2', state: 'waiting', waits: 'an answer' }, { task: 'Tab t3', state: 'waiting', waits: 'you' }, { task: 'Tab t1', state: 'working', waits: undefined }])
  assert.equal(which.counts.waiting, 2)
})

test('with no tab open nobody of the team is there, the lead neither', () => {
  const roster = [agent('ceo', { lead: true }), agent('qa')]
  const m = office({ roster, tabs: [] })
  assert.deepEqual(m.figures.map(f => f.kind), ['hr', 'hr'])
  assert.match(m.note, /No Claude Code tab is open/)
  // The lead has an office and no desk among the others, so nobody moves to another desk when the first tab opens.
  assert.deepEqual([m.plates, office({ roster }).plates].map(p => p.filter(Boolean)), [['qa'], ['qa']])
})

test('whoever is done waits while others of the same set are at work, and leaves when everything is over', () => {
  const memory = {}
  const roster = ['fixer', 'qa', 'docs', 'writer'].map(n => agent(n))
  const set = { startedAt: NOW - 30 * MIN }
  const fixer = ago('a1', 'fixer', 30 * MIN, 20 * MIN)
  const lastJobs = { fixer: { label: 'job a1', at: NOW - 20 * MIN } }
  const look = (ms, ...runs) => office({ roster, lastJobs, past: [fixer], runs, now: NOW + ms }, memory)
  const two = look(0, run('a2', 'qa', set), run('a3', 'general-purpose', set))
  const f = at(two, 'staff:fixer')
  assert.ok(resting(f))
  assert.deepEqual([f.task, f.waits, f.last], ['job a1', ['qa', 'job a3'], lastJobs.fixer])
  assert.deepEqual([two.counts.working, two.counts.idle, two.counts.away], [2, 1, 2])
  assert.deepEqual([away(two, 'fixer'), away(two, 'docs').name], [null, 'docs'])
  const done = run('a3', 'general-purpose', { ...set, state: 'done', endedAt: NOW })
  assert.deepEqual(at(look(1000, run('a2', 'qa', set), done), 'staff:fixer').waits, ['qa'])
  // The last one is done: first its report, then all look back, the last is paid, and everyone has left.
  const last = run('a2', 'qa', { ...set, state: 'done', endedAt: NOW + 2000 })
  const there = ms => look(ms, last).figures.filter(x => x.kind === 'staff').map(x => [x.name, x.place])
  assert.deepEqual(there(3000).map(([n]) => n), ['fixer', 'qa'])
  assert.deepEqual(there(2001 + MEET), [['fixer', 'meeting'], ['qa', 'meeting']])
  assert.deepEqual(there(2001 + MEET + HUDDLE), [['qa', 'desk']])
  assert.deepEqual(there(2001 + MEET + HUDDLE + PAY + 1), [])
})

test('nobody waits for a job given at another time, by another tab, or after being stopped', () => {
  const roster = ['fixer', 'qa'].map(n => agent(n))
  const busy = run('a2', 'qa', { startedAt: NOW - 30 * MIN })
  const there = (over, ...past) => !!at(office({ roster, past, runs: [busy], ...over }), 'staff:fixer')
  assert.equal(there({}, ago('a1', 'fixer', 30 * MIN, 20 * MIN)), true)
  assert.equal(there({}, ago('a1', 'fixer', 29 * MIN, 20 * MIN)), false) // a tab that keeps one agent busy all day does not keep the others
  assert.equal(there({}, ago('a1', 'fixer', 30 * MIN, 20 * MIN, { state: 'stopped' })), false)
  assert.equal(there({ tabs: [tab('t1'), tab('t2')] }, ago('a1', 'fixer', 30 * MIN, 20 * MIN, { tab: 't2' })), false)
  // It has a new job meanwhile: it is at work.
  const again = office({ roster, past: [ago('a1', 'fixer', 30 * MIN, 20 * MIN)], runs: [busy, run('a3', 'fixer')] })
  assert.deepEqual([at(again, 'staff:fixer').state, at(again, 'staff:fixer').waits], ['working', undefined])
})

test('one CEO also where several agents hand out work: the others have a desk like everybody', () => {
  const roster = [agent('planner', { lead: true }), agent('qa'), agent('ceo', { lead: true })]
  for (const tabs of [[], [tab('t1'), tab('t2')]]) {
    const m = office({ roster, tabs })
    assert.deepEqual(m.figures.filter(f => f.place === 'ceo').map(f => f.name), tabs.length ? ['CEO'] : [])
    assert.deepEqual(m.plates.filter(Boolean), ['planner', 'qa'])
  }
})

test('one job given, one report handed back: a call with the CEO, and nobody leaves their desk', () => {
  const fresh = office({ roster: [agent('qa')], runs: [run('a1', 'qa', { startedAt: NOW - 1000 })] })
  assert.deepEqual([at(fresh, 'staff:qa').place, at(fresh, 'ceo').place], ['desk', 'ceo'])
  // With a CEO there is no number to match: the agent's phone says who it is.
  assert.deepEqual(fresh.talks, [{ a: 'ceo', b: 'staff:qa', kind: 'job', at: NOW - 1000, boss: 'CEO' }])
  const done = office({ roster: [agent('qa')], runs: [run('a1', 'qa', { state: 'done', endedAt: NOW - 1000 })] })
  assert.equal(at(done, 'staff:qa').place, 'desk')
  assert.deepEqual(done.talks, [{ a: 'staff:qa', b: 'ceo', kind: 'report', at: NOW - 1000, boss: 'CEO' }])
  const later = office({ roster: [agent('qa')], runs: [run('a1', 'qa', { state: 'done', endedAt: NOW - MEET - PAY - 1 })] })
  assert.equal(at(later, 'staff:qa'), undefined) // it has left
  assert.deepEqual(later.talks, [])
  // Stopped is not a report: no call.
  const stopped = office({ roster: [agent('qa')], runs: [run('a1', 'qa', { state: 'stopped', endedAt: NOW - 1000 })] })
  assert.equal(at(stopped, 'staff:qa'), undefined)
  assert.deepEqual(stopped.talks, [])
})

test('whichever tab gave the job, the phone says CEO', () => {
  const said = tabs => office({ tabs, runs: [run('a1', 'x', { tab: 't2', startedAt: NOW - 1000 })] }).talks.map(t => [t.a, t.boss])
  assert.deepEqual(said([tab('t1'), tab('t2')]), [['ceo', 'CEO']])
  assert.deepEqual(said([tab('t2', { role: 'release-lead' })]), [['ceo', 'CEO']])
  assert.deepEqual(said([tab('t1')]), []) // the tab that gave it is closed
})

test('messages: tab to agent, agent to tab, agent to agent; old and unknown ones draw nothing', () => {
  const msgs = [{ at: NOW - 2000, from: 'main' }, { at: NOW - 1500, to: 'team-lead' }, { at: NOW - 1000, to: 'qa' }, { at: NOW - 900, to: 'nobody' }, { at: NOW - MIN, to: 'qa' }]
  const m = office({ roster: [agent('fixer'), agent('qa')], runs: [run('a1', 'fixer', { messages: msgs }), run('a2', 'qa')] })
  // One cloud per pair: the newest exchange between them.
  assert.deepEqual(m.talks, [
    { a: 'staff:fixer', b: 'staff:qa', kind: 'message', at: NOW - 1000, call: 1 },
    { a: 'staff:fixer', b: 'ceo', kind: 'message', at: NOW - 1500, boss: 'CEO' },
  ])
  assert.equal(at(m, 'staff:fixer').place, 'desk') // a message does not make anyone walk
  const byId = office({ runs: [run('a1', 'x', { messages: [{ at: NOW, to: 'a2' }] }), run('a2', 'y')] })
  assert.deepEqual(byId.talks.map(t => [t.a, t.b]), [['run:a1', 'run:a2']])
})

test('helpers: named by their job, gone after their report and their pay, second run of an own agent beside the first', () => {
  const m = office({ roster: [agent('qa')], runs: [run('a1', 'qa', { startedAt: NOW - 9 * MIN }), run('a2', 'qa'), run('a3', 'general-purpose')] })
  assert.equal(at(m, 'staff:qa').task, 'job a1')
  assert.deepEqual([at(m, 'run:a2').name, at(m, 'run:a2').kind], ['qa 2', 'helper'])
  assert.equal(at(m, 'run:a3').name, 'job a3')
  assert.equal(office({ runs: [run('a3', 'general-purpose', { state: 'done', endedAt: NOW - MEET - PAY - 1 })] }).figures.filter(f => f.kind === 'helper').length, 0)
})

test('desks: own agents keep theirs, a helper keeps its own while others leave, at least eight in all', () => {
  const memory = {}
  const roster = [agent('fixer'), agent('qa')]
  const first = office({ roster, runs: [run('a1', 'x'), run('a2', 'x'), run('a3', 'qa')] }, memory)
  assert.deepEqual(['run:a1', 'run:a2', 'staff:qa'].map(k => at(first, k).desk), [2, 3, 1])
  const next = office({ roster, runs: [run('a2', 'x'), run('a4', 'x')] }, memory)
  assert.deepEqual(['run:a2', 'run:a4'].map(k => at(next, k).desk), [3, 2])
  assert.equal(next.desks, 8)
  assert.deepEqual(next.plates.slice(0, 3), ['fixer', 'qa', ''])
  const many = office({ runs: Array.from({ length: 11 }, (_, i) => run(`b${i}`, 'x')) })
  assert.equal(new Set(many.figures.filter(f => f.place === 'desk').map(f => f.desk)).size, 11)
  assert.ok(many.desks >= 11)
})

test('a big roster: those at work are always drawn, the rest is a count', () => {
  const roster = Array.from({ length: 60 }, (_, i) => agent(`agent-${String(i).padStart(2, '0')}`))
  const m = office({ roster, runs: [run('a1', 'agent-59')] })
  assert.deepEqual(m.figures.filter(f => f.kind === 'staff').map(f => [f.name, f.state]), [['agent-59', 'working']])
  assert.equal(m.plates.filter(Boolean).length, MAX_STAFF)
  assert.equal(m.hidden, 60 - MAX_STAFF)
  assert.deepEqual([m.counts.idle, m.counts.away], [0, 59])
  // Whoever waits is drawn as well, however far down the list.
  const names = roster.slice(30).map(a => a.name)
  const many = office({ roster, ...waiting(names.slice(0, 20)) })
  assert.equal(many.figures.filter(f => f.kind === 'staff').length, 20)
})

test('nothing to show says why', () => {
  assert.match(office({ tabs: [] }).note, /No Claude Code tab is open/)
  assert.match(office({}).note, /no agents of its own/)
  assert.equal(office({ roster: [agent('qa')] }).note, undefined)
})

test('seats: the same desk every time, also after being away, and the same chair in the meeting room while others come and go', () => {
  const memory = {}
  const roster = [agent('a'), agent('b'), agent('c')]
  const idle = office({ roster }, memory)
  assert.deepEqual(idle.plates.slice(0, 3), ['a', 'b', 'c'])
  assert.equal(idle.seats.ceo, 1)
  const two = office({ roster, runs: [run('r1', 'a', { startedAt: NOW - 2000 }), run('r2', 'b', { startedAt: NOW - 1000 })] }, memory)
  assert.deepEqual(['a', 'b'].map(n => at(two, `staff:${n}`).place), ['meeting', 'meeting'])
  assert.deepEqual(['a', 'b'].map(n => at(two, `staff:${n}`).desk), [0, 1])
  assert.deepEqual(two.plates, idle.plates)
  assert.equal(two.seats.cafe, idle.seats.cafe) // the cafeteria does not change size with who is in it
  const one = office({ roster, runs: [run('r1', 'a', { startedAt: NOW - MEET - 500 }), run('r2', 'b', { startedAt: NOW - MEET + 500 })] }, memory)
  assert.equal(at(one, 'staff:a').place, 'desk')
  assert.deepEqual([at(one, 'staff:b').place, at(one, 'staff:b').seat], ['meeting', at(two, 'staff:b').seat])
  // A helper takes no desk of somebody who is away, and the floor does not change with who is in.
  const helped = office({ roster, runs: [run('h', 'x')] }, memory)
  assert.deepEqual([at(helped, 'run:h').desk, helped.plates, helped.desks], [3, idle.plates, idle.desks])
})

test('a lead is not drawn idle while a tab does its job, however the tab was started', () => {
  const roster = [agent('ceo', { lead: true }), agent('qa')]
  const m = office({ roster })
  assert.equal(at(m, 'staff:ceo'), undefined)
  assert.equal(m.counts.away, 1)
  assert.equal(at(office({ roster, runs: [run('a1', 'ceo')] }), 'staff:ceo').place, 'desk') // unless it runs as an agent
})

test('the list of jobs: a helper is listed by its kind, since its name is the job', () => {
  const m = office({ roster: [agent('qa')], runs: [run('a1', 'qa'), run('a2', 'general-purpose')] })
  assert.deepEqual(m.working.map(w => [w.who, w.task]), [['qa', 'job a1'], ['general-purpose', 'job a2']])
})

test('coffee: a few of those who wait at a time, everyone in turn, and never someone at work', () => {
  const names = Array.from({ length: 12 }, (_, i) => `agent-${i}`)
  const memory = {}
  const been = new Set()
  let before
  for (let minute = 0; minute < 12; minute++) {
    const { past, runs } = waiting(names.filter(n => n !== 'agent-3'))
    const m = office({ roster: names.map(n => agent(n)), past, runs: [...runs, run('r1', 'agent-3')], now: NOW + minute * BREAK }, memory)
    const cafe = m.figures.filter(f => f.place === 'cafe').map(f => f.name)
    assert.ok(cafe.length >= 1 && cafe.length <= 4, `minute ${minute}: ${cafe.length}`)
    assert.ok(m.figures.filter(f => f.kind === 'staff' && f.place === 'desk').length >= 8) // the rest sit at their desks
    assert.equal(at(m, 'staff:agent-3').place, 'desk')
    assert.ok(cafe.length <= m.seats.cafe)
    if (before) assert.ok(cafe.filter(n => !before.includes(n)).length <= 1) // one goes, one comes back
    before = cafe
    for (const n of cafe) been.add(n)
  }
  assert.equal(been.size, 11)
})

test('coffee: a team of one does not live in the cafeteria', () => {
  const places = Array.from({ length: 9 }, (_, i) => at(office({ roster: [agent('solo')], ...waiting(['solo']), now: NOW + i * BREAK }), 'staff:solo').place)
  assert.ok(places.includes('cafe') && places.filter(p => p === 'desk').length >= 5, places.join())
  // Nobody comes in for a coffee.
  for (let i = 0; i < 9; i++) assert.deepEqual(office({ roster: [agent('solo')], now: NOW + i * BREAK }).figures.filter(f => f.place === 'cafe'), [])
})

test('records it cannot read are said out loud', () => {
  assert.equal(office({ unreadable: 0 }).warn, undefined)
  assert.match(office({ unreadable: 2 }).warn, /2 agents.*cannot be read.*may be wrong/)
})

test('HR: salaries and skills in every office, no head over them, and neither counted as an agent', () => {
  for (const m of [office({}), office({ tabs: [] }), office({ roster: [agent('qa')] })]) {
    assert.deepEqual(m.figures.filter(f => f.kind === 'hr').map(f => [f.name, f.place, f.state]), [['Salaries', 'payroll', 'idle'], ['Skills', 'payroll', 'idle']])
    assert.deepEqual(m.figures.filter(f => f.kind === 'hr').map(f => f.seat), [0, 1])
    assert.equal(m.counts.working, 0)
  }
  assert.deepEqual(office({ roster: [agent('qa')] }).counts, { working: 0, idle: 0, meeting: 0, away: 1, waiting: 0, tabs: 1 })
})

test('skills: at work for a moment after a skill of the repository changed or an open tab loaded one, and salaries has no part in it', () => {
  const states = over => ['hr', 'hr-skills'].map(k => at(office(over), k).state)
  const [now, before] = [{ name: 'ship', at: NOW - NEWS + 1 }, { name: 'ship', at: NOW - NEWS - 1 }]
  assert.deepEqual(states({ skills: { count: 3, changed: before, loaded: before } }), ['idle', 'idle'])
  assert.deepEqual(states({ skills: { count: 3, changed: now } }), ['idle', 'working'])
  assert.deepEqual(states({ skills: { count: 0, loaded: now } }), ['idle', 'working'])
  // A file dated in the future is no news for ever.
  assert.deepEqual(states({ skills: { count: 3, changed: { name: 'ship', at: NOW + 60 * MIN } } }), ['idle', 'idle'])
  const pays = { runs: [run('a2', 'general-purpose', { state: 'done', endedAt: NOW - MEET - 1 })] }
  assert.deepEqual(states(pays), ['working', 'idle'])
  // It is in no count, and what was read goes on to the page.
  const m = office({ skills: { count: 3, changed: now } })
  assert.deepEqual([m.counts.working, m.working, m.skills], [0, [], { count: 3, changed: now }])
  assert.equal(office({}).skills, undefined) // as from an older reader
})

test('salary: after its report HR calls the agent, once per finished job, and only for a finished one', () => {
  const ended = (ago, state = 'done') => office({ roster: [agent('qa')], runs: [run('a1', 'qa', { state, endedAt: NOW - ago })] })
  assert.equal(at(ended(MEET - 1), 'staff:qa').paid, undefined) // first the report
  const paid = ended(MEET + 1)
  assert.deepEqual([at(paid, 'staff:qa').place, at(paid, 'staff:qa').state, at(paid, 'staff:qa').paid], ['desk', 'idle', 'a1'])
  assert.deepEqual(paid.talks, [{ a: 'hr', b: 'staff:qa', kind: 'pay', at: NOW, call: 1 }])
  assert.deepEqual([at(paid, 'hr').place, at(paid, 'hr').state], ['payroll', 'working'])
  assert.deepEqual([paid.counts.working, paid.counts.idle, paid.working.length], [0, 1, 0])
  const after = ended(MEET + PAY + 1)
  assert.equal(at(after, 'staff:qa'), undefined) // paid, and gone
  assert.deepEqual([after.talks, at(after, 'hr').state], [[], 'idle'])
  assert.deepEqual(ended(MEET + 1, 'stopped').talks, [])
  const helper = office({ runs: [run('a2', 'general-purpose', { state: 'done', endedAt: NOW - MEET - 1 })] }) // before it leaves
  assert.deepEqual([at(helper, 'run:a2').place, at(helper, 'run:a2').paid], ['desk', 'a2'])
})

test('salary: an agent on the phone with another agent is not drawn into that call by HR', () => {
  const m = office({ roster: [agent('a'), agent('b')], runs: [run('r1', 'a', { messages: [{ at: NOW, to: 'b' }] }), run('r2', 'b', { state: 'done', endedAt: NOW - MEET - 1 })] })
  assert.equal(at(m, 'staff:b').paid, 'r2')
  assert.deepEqual(m.talks.map(t => [t.a, t.b, t.call]), [['staff:a', 'staff:b', 1]])
})

test('the meeting room has a chair for everyone, whoever is in it', () => {
  const roster = Array.from({ length: 15 }, (_, i) => agent(`agent-${i}`))
  const m = office({ roster, tabs: [tab('t1'), tab('t2')], runs: [run('a1', 'general-purpose')] })
  assert.equal(m.seats.meeting, 15 + 1 + 1)
  // Helpers come and go: the room grows for them once and stays, or everything below it would jump each time.
  const memory = {}
  const chairs = n => office({ roster, runs: Array.from({ length: n }, (_, i) => run(`h${i}`, 'general-purpose')) }, memory).seats.meeting
  assert.deepEqual([chairs(1), chairs(3), chairs(0), chairs(2)], [17, 19, 19, 19])
  assert.equal(office({ repo: { key: 'other', label: 'other' } }, memory).seats.meeting, 1)
})

test('a huddle: jobs given out together, or reports handed back together, bring the CEO, whose own desk stays', () => {
  const fresh = (id, over) => run(id, 'x', { startedAt: NOW - 1000, ...over })
  const tabs = [tab('t1'), tab('t2')]
  const m = office({ tabs, runs: [fresh('a1'), fresh('a2')] })
  assert.deepEqual([at(m, 'ceo').place, m.seats.ceo], ['meeting', 1])
  assert.equal(new Set(m.figures.filter(f => f.place === 'meeting').map(f => f.seat)).size, 3)
  assert.ok(m.talks.length === 2 && m.talks.every(t => !('call' in t) && !('boss' in t))) // face to face: no phones
  const back = office({ tabs, runs: ['a1', 'a2'].map(id => fresh(id, { state: 'done', endedAt: NOW - 1000 })) })
  assert.deepEqual(['run:a1', 'run:a2', 'ceo'].map(k => at(back, k).place), ['meeting', 'meeting', 'meeting'])
  // Not together: two tabs; a job given while another reports; two jobs some seconds apart. Those are calls.
  const alone = runs => office({ tabs, runs }).figures.every(f => f.place !== 'meeting')
  assert.ok(alone([fresh('a1'), fresh('a2', { tab: 't2' })]))
  assert.ok(alone([fresh('a1'), fresh('a2', { state: 'done', startedAt: NOW - 9 * MIN, endedAt: NOW - 1000 })]))
  assert.ok(alone([fresh('a1'), fresh('a2', { startedAt: NOW - 7000 })]))
  // A CEO that waits for you stays at its desk; nobody turns round half way because of it.
  const waiting = office({ tabs: [tab('t1', { status: 'waiting' })], runs: [fresh('a1'), fresh('a2')] })
  assert.deepEqual([at(waiting, 'ceo').place, at(waiting, 'run:a1').place], ['ceo', 'meeting'])
  // Another tab that waits does not keep it from the huddle; it stays amber there.
  const other = office({ tabs: [tab('t1'), tab('t2', { status: 'waiting' })], runs: [fresh('a1'), fresh('a2')] })
  assert.deepEqual([at(other, 'ceo').place, at(other, 'ceo').state], ['meeting', 'waiting'])
})

test('calls between agents: one number for everyone on the same call, kept until it ends', () => {
  const memory = {}
  const say = (to, ms) => ({ at: NOW + ms, to })
  const names = ['a', 'b', 'c', 'd', 'e']
  const look = (msgs, ms) => {
    const m = office({ roster: names.map(n => agent(n)), runs: names.map(n => run(`r-${n}`, n, { messages: msgs[n] ?? [] })), now: NOW + ms }, memory)
    return Object.fromEntries(m.talks.map(t => [`${t.a.slice(-1)}${t.b.slice(-1)}`, t.call]))
  }
  assert.deepEqual(look({ a: [say('b', 0)] }, 0), { ab: 1 })
  assert.deepEqual(look({ a: [say('b', 0)], c: [say('d', 4000)] }, 4000), { cd: 2, ab: 1 })
  // The first call ends: the second keeps its number, and a new one takes the free one.
  assert.deepEqual(look({ c: [say('d', 4000)] }, MEET + 1000), { cd: 2 })
  assert.deepEqual(look({ c: [say('d', 4000)], a: [say('b', MEET + 2000)] }, MEET + 2000), { ab: 1, cd: 2 })
  // Three on one call share its number.
  assert.deepEqual(look({ c: [say('d', 4000)], d: [say('e', MEET + 3000)], a: [say('b', MEET + 2000)] }, MEET + 3000), { de: 2, ab: 1, cd: 2 })
})

test('two in the meeting room talk face to face; one there and one at a desk need the phone', () => {
  const roster = [agent('a'), agent('b'), agent('c')]
  const joined = { startedAt: NOW - 1000 }
  const m = office({ roster, runs: [run('r1', 'a', { ...joined, messages: [{ at: NOW, to: 'b' }, { at: NOW, to: 'c' }] }), run('r2', 'b', joined), run('r3', 'c')] })
  const call = other => m.talks.find(t => t.a === 'staff:a' && t.b === `staff:${other}`).call
  assert.deepEqual([call('b'), call('c')], [undefined, 1])
})

test('salary: HR has four people on the line at once; the others wait at their desk, in turn', () => {
  const memory = {}
  const roster = Array.from({ length: 6 }, (_, i) => agent(`a${i}`))
  const look = ms => {
    const m = office({ roster, tabs: roster.map((_, i) => tab(`t${i}`)), runs: roster.map((a, i) => run(`r${i}`, a.name, { tab: `t${i}`, state: 'done', endedAt: NOW + i })), now: NOW + ms }, memory)
    assert.ok(m.figures.filter(f => f.kind === 'staff').every(f => f.place === 'desk' || (f.place === 'cafe' && !f.paid)))
    assert.deepEqual(m.talks.map(t => t.b.slice(6)).sort(), m.figures.filter(f => f.paid).map(f => f.name))
    assert.ok(m.talks.every(t => t.call === 1))
    return { paid: m.figures.filter(f => f.paid).map(f => f.name), hr: at(m, 'hr').state }
  }
  const first = ['a0', 'a1', 'a2', 'a3']
  assert.deepEqual(look(MEET + 100), { paid: first, hr: 'working' })
  assert.deepEqual(look(MEET + 100 + PAY), { paid: first, hr: 'working' })
  assert.deepEqual(look(MEET + 200 + PAY), { paid: ['a4', 'a5'], hr: 'working' })
  assert.deepEqual(look(MEET + 300 + 2 * PAY), { paid: [], hr: 'idle' }) // each of them once
})

test('salary: whoever was paid before this tab looked is not paid again, a second job is', () => {
  const memory = {}
  const look = (over, ms) => at(office({ roster: [agent('qa')], runs: [run('a1', 'qa', over)], now: NOW + ms }, memory), 'staff:qa')?.paid
  assert.equal(look({ state: 'done', endedAt: NOW - MEET - PAY - 1 }, 0), undefined)
  assert.equal(look({ startedAt: NOW - 9 * MIN }, 1000), undefined) // a message woke it
  assert.equal(look({ state: 'done', endedAt: NOW + 2000 }, 2000 + MEET + 1), 'a1')
})

test('two runs of one own agent: the figure that did the work reports it and is paid', () => {
  const memory = {}
  const first = run('a1', 'qa', { startedAt: NOW - 9 * MIN })
  const second = run('a2', 'qa')
  const look = (runs, ms = 0) => office({ roster: [agent('qa')], runs, now: NOW + ms }, memory)
  assert.equal(at(look([first, second]), 'staff:qa').task, 'job a1')
  const done = { ...first, state: 'done', endedAt: NOW }
  const report = look([done, second], 1000)
  assert.deepEqual([at(report, 'staff:qa').place, at(report, 'run:a2').place, at(report, 'run:a1'), at(report, 'run:a2').name], ['desk', 'desk', undefined, 'qa 2'])
  assert.deepEqual(report.talks.map(t => [t.a, t.kind]), [['staff:qa', 'report']])
  assert.deepEqual([at(look([done, second], MEET + 1), 'staff:qa').paid, at(look([second], MEET + PAY + 2000), 'staff:qa').task], ['a1', 'job a2'])
})

test('a set of jobs is over: everyone who had one meets the CEO to look back, once, and then goes on', () => {
  const memory = {}
  const roster = ['fixer', 'qa', 'docs'].map(n => agent(n))
  const past = [ago('a1', 'fixer', 20 * MIN, 8 * MIN)]
  const runs = [ago('a2', 'qa', 15 * MIN, 0)]
  const look = ms => office({ roster, past, runs, now: NOW + ms }, memory)
  assert.deepEqual(look(MEET).figures.filter(f => f.place === 'meeting'), []) // first the last report, by phone
  const m = look(MEET + 1)
  assert.deepEqual(m.figures.filter(f => f.place === 'meeting').map(f => f.key), ['ceo', 'staff:fixer', 'staff:qa'])
  assert.deepEqual(m.talks.map(t => [t.b, t.kind, 'call' in t, 'boss' in t]), [['ceo', 'review', false, false], ['ceo', 'review', false, false]])
  assert.deepEqual([m.counts.working, m.figures.some(f => f.paid)], [0, false]) // the pay waits
  assert.deepEqual([m.counts.meeting, m.counts.idle, m.counts.away], [2, 0, 1]) // in a meeting is not waiting
  assert.deepEqual(m.review, { at: NOW, jobs: 2, done: 2, gaps: [] })
  const after = look(MEET + HUDDLE + 1)
  assert.deepEqual(after.figures.filter(f => f.place === 'meeting'), [])
  assert.deepEqual([at(after, 'staff:qa').paid, at(after, 'staff:fixer'), at(after, 'ceo').place], ['a2', undefined, 'ceo'])
  assert.deepEqual(after.review, m.review) // it can still be read later
})

test('no looking back after a single job, or while one of the set is still at work', () => {
  const roster = ['fixer', 'qa'].map(n => agent(n))
  const quiet = over => {
    const m = office({ roster, ...over })
    return m.review === undefined && m.figures.every(f => f.place !== 'meeting')
  }
  assert.ok(quiet({ runs: [ago('a1', 'qa', 9 * MIN, MEET + 1)] }))
  assert.ok(quiet({ past: [ago('a1', 'fixer', 20 * MIN, 10 * MIN)], runs: [ago('a2', 'qa', 9 * MIN, MEET + 1)] })) // one after the other: two single jobs
  assert.ok(quiet({ runs: [run('a1', 'fixer', { startedAt: NOW - 20 * MIN }), ago('a2', 'qa', 9 * MIN, MEET + 1)] }))
  // The jobs of two tabs are not one set.
  assert.ok(quiet({ tabs: [tab('t1'), tab('t2')], runs: [ago('a1', 'fixer', 9 * MIN, MEET + 1), ago('a2', 'qa', 9 * MIN, MEET + 1, { tab: 't2' })] }))
})

test('looking back: whoever has a new job stays at it, and a CEO that waits for you stays at its desk', () => {
  const roster = ['fixer', 'qa'].map(n => agent(n))
  const over = [ago('a1', 'fixer', 9 * MIN, 5 * MIN), ago('a2', 'qa', 9 * MIN, MEET + 1)]
  const m = office({ roster, tabs: [tab('t1', { status: 'waiting' })], past: over.slice(0, 1), runs: [over[1], run('a3', 'fixer', { startedAt: NOW - 5000 })] })
  assert.deepEqual(['staff:fixer', 'staff:qa', 'ceo'].map(k => at(m, k).place), ['desk', 'meeting', 'ceo'])
  assert.equal(at(m, 'staff:fixer').state, 'working')
})

test('looking back: helpers that had left come in again without a desk, a dozen at most', () => {
  const past = Array.from({ length: 30 }, (_, i) => ago(`h${String(i).padStart(2, '0')}`, 'general-purpose', 30 * MIN, 5 * MIN + i))
  const m = office({ past, runs: [ago('z', 'Explore', 30 * MIN, MEET + 1)] })
  const there = m.figures.filter(f => f.place === 'meeting' && f.kind === 'helper')
  assert.equal(there.length, 12)
  assert.ok(there.some(f => f.key === 'run:z') && there.filter(f => f.desk !== undefined).length === 1)
  assert.equal(m.desks, 8)
  assert.equal(m.review.jobs, 31)
})

test('the gaps: which jobs of the set did not finish', () => {
  const past = Array.from({ length: 7 }, (_, i) => ago(`x${i}`, 'qa', 9 * MIN, 5 * MIN, { state: 'stopped' }))
  const { review } = office({ roster: [agent('qa')], past, runs: [ago('z', 'general-purpose', 9 * MIN, MEET + 1)] })
  assert.deepEqual([review.jobs, review.done, review.gaps.length], [8, 1, 7])
  assert.deepEqual(review.gaps[0], { name: 'qa', task: 'job x0' })
})

test('jobs given together are a set, although somebody else has been at work all day', () => {
  const roster = ['builder', 'reviewer', 'checker', 'fixer'].map(n => agent(n))
  const long = run('l', 'builder', { startedAt: NOW - 440 * MIN })
  const pair = [ago('a1', 'reviewer', 77 * MIN, 5 * MIN), ago('a2', 'checker', 77 * MIN, MEET + 1)]
  const m = office({ roster, past: [pair[0]], runs: [long, pair[1]] })
  assert.deepEqual(m.figures.filter(f => f.place === 'meeting').map(f => f.name), ['CEO', 'reviewer', 'checker'])
  assert.deepEqual([m.review.jobs, at(m, 'staff:builder').state], [2, 'working'])
  // Jobs given one by one wait until nobody of that tab is at work, and are then looked back on together, without the pair.
  const singles = [ago('l', 'builder', 440 * MIN, MEET + 1), ago('s', 'fixer', 300 * MIN, 200 * MIN)]
  const end = office({ roster, past: [singles[1], pair[0], { ...pair[1], endedAt: NOW - 4 * MIN }], runs: [singles[0]] })
  assert.deepEqual([end.review.jobs, end.figures.filter(f => f.place === 'meeting').map(f => f.name)], [2, ['CEO', 'builder', 'fixer']])
  // When the pair is the last to end, there is one huddle for all of them.
  const both = office({ roster, past: [singles[1], pair[0], { ...singles[0], endedAt: NOW - 9 * MIN }], runs: [pair[1]] })
  assert.equal(both.review.jobs, 4)
})

test('the manager has a place of its own and is in no count; its dot is green while Claude is asked', () => {
  const roster = [agent('fixer'), agent('qa')]
  const without = office({ roster, runs: [run('a1', 'fixer')] })
  assert.equal(at(without, 'manager'), undefined)
  for (const calling of [false, true]) {
    const manager = { facts: [], say: 'calm', calling, calls: 0, tokens: 0, limit: 60 }
    const m = office({ roster, runs: [run('a1', 'fixer')], manager })
    assert.deepEqual(at(m, 'manager'), { key: 'manager', kind: 'manager', name: 'Manager', place: 'manager', seat: 0, state: calling ? 'working' : 'idle' })
    assert.deepEqual([m.manager, m.counts, m.seats, m.desks, m.working], [manager, without.counts, without.seats, without.desks, without.working])
  }
})

test('the limits for the wall board pass through as the status bar read them; none is none', () => {
  const limits = { five: { percent: 18, resetsAt: '2026-12-26T16:12:00Z' }, week: { percent: 77, resetsAt: '2026-12-29T14:00:00Z' }, at: NOW }
  assert.deepEqual(office({ limits }).limits, limits)
  assert.equal(office({}).limits, undefined)
})

test('a folder on a desk for each job its agent finished today; what other agents finished is only counted', () => {
  const roster = [agent('fixer'), agent('qa'), agent('writer'), agent('constructor')]
  const m = office({ roster, doneToday: { fixer: 7, qa: 1, 'general-purpose': 4, Explore: 2 } })
  const pile = name => m.piles[m.plates.indexOf(name)]
  assert.deepEqual([pile('fixer'), pile('qa'), pile('writer'), pile('constructor')], [7, 1, 0, 0])
  assert.equal(m.piles.length, m.desks) // a free desk has none
  assert.deepEqual(m.done, { total: 14, others: 6 })
  // A helper at a desk has no plate there: what its kind finished stays among the others.
  const helper = office({ roster, runs: [run('h1', 'general-purpose')], doneToday: { 'general-purpose': 4 } })
  assert.deepEqual([helper.piles.reduce((s, n) => s + n, 0), helper.done], [0, { total: 4, others: 4 }])
  // Nothing counted, as from an older reader: no piles.
  const none = office({ roster })
  assert.deepEqual([none.piles.every(n => n === 0), none.done], [true, { total: 0, others: 0 }])
})
