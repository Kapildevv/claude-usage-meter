// The Office tab's model: who is in, who stands where, in which colour, and who is talking to whom. Pure: no disk and
// no clock of its own (sources.js reads, this file decides, media/office.js draws).
'use strict'

const MEET = 10_000 // how long a job given, a report or a message stays visible
const PAY = 7_000 // and then HR's call: the way back from the meeting room, and two seconds of joy
const HR_LINES = 4 // people HR has on the phone at once
const NEWS = 20_000 // how long a skill that was changed or loaded keeps skills at work: the folder is looked at every ten seconds
const TOGETHER = 2_000 // jobs given out together start within one second of each other; the next ones came 20 s later or more
const HUDDLE = 20_000 // looking back on a set of jobs: the way there, and a talk
const VISITORS = 12 // helpers that come back for it: 95 of 100 real sets had 15 jobs or fewer
const MAX_STAFF = 24 // more figures than this is a crowd, not a picture
const BREAK = 60_000 // each minute the turn for a coffee passes from one agent to the next
const MAX_BREAK = 4
const MIN_DESKS = 8 // the owner's sketch: two rows of four
const TAB_NAMES = new Set(['main', 'team-lead'])
const WAITS = { 'permission prompt': 'a permission', 'input needed': 'an answer' }

/** Each of these keeps its place; a newcomer takes the lowest free one. */
function seat(desks, keys) {
  const here = new Set(keys)
  for (const k of desks.keys()) if (!here.has(k)) desks.delete(k)
  const taken = new Set(desks.values())
  let next = 0
  for (const k of keys) {
    if (desks.has(k)) continue
    while (taken.has(next)) next++
    taken.add(next)
    desks.set(k, next)
  }
}

const hash = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/**
 * Whose turn it is for a coffee. For show only: Claude Code records no breaks. The turn goes round the whole
 * team in a fixed order, so it depends on the clock alone; someone at work or away simply misses it.
 */
function onBreak(staff, now) {
  const cups = Math.min(MAX_BREAK, Math.max(1, Math.round(staff.length / 4)))
  const round = Math.max(staff.length, cups * 3) // a small team has turns nobody takes
  const first = Math.floor(now / BREAK) % round
  const names = staff.map(a => a.name).sort((a, b) => hash(a) - hash(b) || (a < b ? -1 : 1))
  return { cups, names: new Set(Array.from({ length: cups }, (_, i) => names[(first + i) % round])) }
}

/** The own agents that have a desk: those who are in, then those who had one before, then the first of the rest. */
function pickStaff(staff, active, before) {
  if (staff.length <= MAX_STAFF) return staff
  const rank = a => (active.has(a.name) ? 0 : before.has(`staff:${a.name}`) ? 1 : 2)
  const chosen = new Set([...staff].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_STAFF))
  return staff.filter(a => chosen.has(a))
}

const endOf = r => (r.state === 'working' ? Infinity : r.endedAt)

/** These jobs in the order they were given, each in one group with the last one as long as `joins` says so. */
function grouped(jobs, joins) {
  const out = []
  for (const r of [...jobs].sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1))) {
    const last = out[out.length - 1]
    if (last && joins(last, r)) {
      last.jobs.push(r)
      last.over = Math.max(last.over, endOf(r))
    } else out.push({ jobs: [r], over: endOf(r) })
  }
  return out
}

/** The jobs of one tab that were given out together, over or not. */
const givenTogether = jobs => grouped(jobs, (g, r) => r.startedAt - g.jobs[g.jobs.length - 1].startedAt <= TOGETHER).filter(g => g.jobs.length > 1)

/**
 * The sets of jobs of one tab that are over. Jobs given together are a set, whoever else is at work: a tab can keep one
 * agent busy all day. Those given one by one are a set once nobody of the tab is at work.
 */
function setsOver(jobs) {
  const given = givenTogether(jobs)
  const paired = new Set(given.flatMap(g => g.jobs))
  for (const spell of grouped(jobs, (g, r) => r.startedAt <= g.over)) {
    const single = spell.jobs.filter(r => !paired.has(r))
    const last = given.find(g => g.over === spell.over && spell.jobs.includes(g.jobs[0]))
    if (last) last.jobs.push(...single)
    else if (single.length > 1) given.push({ jobs: single, over: spell.over })
  }
  return given.filter(g => g.over < Infinity)
}

/** One number for everybody on the same call. A call keeps its number until it ends; a new one takes the lowest free. */
function dial(talks, memory) {
  let calls = []
  for (const t of talks) {
    const joined = calls.filter(c => c.has(t.a) || c.has(t.b))
    calls = [...calls.filter(c => !joined.includes(c)), new Set([t.a, t.b, ...joined.flatMap(c => [...c])])]
  }
  const numbers = new Map() // figure -> number
  const used = new Set()
  const give = (call, n) => {
    used.add(n)
    for (const k of call) numbers.set(k, n)
  }
  const fresh = calls.filter(call => {
    const had = [...call].map(k => memory.phones.get(k)).filter(n => n && !used.has(n))
    if (had.length) give(call, Math.min(...had))
    return !had.length
  })
  for (const call of fresh) {
    let n = 1
    while (used.has(n)) n++
    give(call, n)
  }
  memory.phones = numbers
  for (const t of talks) t.call = numbers.get(t.a)
}

function buildOffice(snap, memory = {}) {
  const { roster, runs, now } = snap
  if (memory.repo !== snap.repo?.key) Object.assign(memory, { repo: snap.repo?.key, desks: new Map(), meeting: new Map(), cafe: new Map(), phones: new Map(), pay: new Map(), shows: new Map(), chairs: 0 })
  const recent = at => now - at <= MEET

  const tabs = [...snap.tabs].sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1))
  // One CEO, however many tabs are open: it is all of them. One that waits for the user counts first, then one at work.
  const states = tabs.map(t => ({ task: t.title, state: t.status === 'waiting' ? 'waiting' : t.status === 'busy' ? 'working' : 'idle', waits: t.status === 'waiting' ? (WAITS[t.waitingFor] ?? 'you') : undefined }))
  const sorted = ['waiting', 'working', 'idle'].flatMap(x => states.filter(t => t.state === x))
  const roles = new Set(tabs.map(t => t.role))
  const boss = tabs.length ? { key: 'ceo', kind: 'tab', name: (roles.size === 1 && tabs[0].role) || 'CEO', place: 'ceo', state: sorted[0].state, tabs: sorted } : undefined

  // Once a set of jobs is over and its last report is in, those who had one meet their CEO to look back on it.
  const jobsOf = tabs.map(t => [...(snap.past ?? []), ...runs].filter(r => r.tab === t.id))
  const sets = jobsOf.flatMap((jobs, i) => setsOver(jobs).map(s => ({ ...s, tab: `tab:${tabs[i].id}` })))
  const backAt = new Map() // run -> the set it looks back on right now
  for (const s of sets) if (now - s.over > MEET && now - s.over <= MEET + HUDDLE) for (const r of s.jobs) backAt.set(r.id, s)
  const looking = [...new Set(backAt.values())]
  const mine = name => looking.find(s => s.jobs.some(r => r.type === name))
  const review = sets.sort((a, b) => b.over - a.over)[0]
  memory.review = review // with its jobs, for huddle.js: the page gets no more than the lines below

  // Waiting for their turn: done with their own job, while others that were given one in the same moment are still at it. Until the look back.
  // Only of jobs given together: of those given one by one nobody can say whether another one comes.
  const waiting = new Map() // kind of agent -> [its job, whom it waits for]
  for (const g of jobsOf.flatMap(givenTogether)) {
    const busy = g.jobs.filter(r => r.state === 'working')
    const left = busy.length ? busy : g.jobs.filter(r => recent(r.endedAt)) // the last one reports first
    if (left.length) for (const r of g.jobs) if (r.state === 'done' && !left.includes(r)) waiting.set(r.type, [r, left.map(x => (roster.some(a => a.name === x.type) ? x.type : x.label || x.type))])
  }

  // Pay, after the report and the look back: HR calls whoever finished a job when one of its lines is free, in the order they finished.
  const { pay } = memory // run -> when HR called, undefined while it waits for a line
  const ended = runs.filter(r => r.state === 'done' && !recent(r.endedAt)).sort((a, b) => a.endedAt - b.endedAt || (a.id < b.id ? -1 : 1))
  for (const id of pay.keys()) if (!ended.some(r => r.id === id)) pay.delete(id)
  const called = r => now - pay.get(r.id) <= PAY
  const waits = r => pay.has(r.id) && pay.get(r.id) === undefined
  let free = HR_LINES - ended.filter(called).length
  for (const r of ended) {
    if (!pay.has(r.id) && now - r.endedAt <= MEET + PAY) pay.set(r.id, undefined) // ended longer ago: before this tab looked
    if (waits(r) && !backAt.has(r.id) && free-- > 0) pay.set(r.id, now)
  }

  // At work, handing back a report, waiting for the pay or getting it. A run that just stopped has nothing to hand back.
  const active = runs
    .filter(r => r.state === 'working' || (r.state === 'done' && (recent(r.endedAt) || waits(r) || called(r))))
    .sort((a, b) => (a.state === 'done') - (b.state === 'done') || a.startedAt - b.startedAt || (a.id < b.id ? -1 : 1))
  const byType = new Map()
  for (const r of active) byType.set(r.type, [...(byType.get(r.type) ?? []), r])

  // A tab started as an agent is that agent, and any open tab does the CEO's job, in an office of its own: neither has a desk among the others.
  const chief = roster.find(a => a.lead && /(^|[-_])ceo$/i.test(a.name)) ?? roster.find(a => a.lead)
  const staff = roster.filter(a => byType.has(a.name) || !(roles.has(a.name) || a === chief))
  const shown = pickStaff(staff, new Set([...byType.keys(), ...waiting.keys(), ...looking.flatMap(s => s.jobs.map(r => r.type))]), memory.desks)
  const shownNames = new Set(shown.map(a => a.name))

  // One job given or one report handed back is a phone call. Several at once are a huddle.
  const close = (a, b) => Math.abs(a - b) <= TOGETHER
  const huddles = r => runs.some(x => x !== r && x.tab === r.tab && (r.state === 'done' ? x.state === 'done' && close(x.endedAt, r.endedAt) : close(x.startedAt, r.startedAt)))
  const figureOf = new Map() // run -> figure
  const reviews = [] // [figure, the set it looks back on]
  const lookBack = (f, set) => {
    reviews.push([f, set])
    return Object.assign(f, { place: 'meeting', back: true })
  }
  const atWork = (r, over, set) => {
    const done = r.state === 'done'
    const f = { ...over, place: 'desk', task: r.label || r.type }
    figureOf.set(r, f)
    if (done && !recent(r.endedAt)) {
      Object.assign(f, { state: 'idle' })
      return called(r) ? Object.assign(f, { paid: r.id }) : set ? lookBack(f, set) : f
    }
    if (recent(done ? r.endedAt : r.startedAt) && huddles(r)) f.place = 'meeting'
    return Object.assign(f, { state: 'working', tool: done ? undefined : r.tool, reporting: done || undefined, startedAt: r.startedAt })
  }
  // Who is in: at work, done with a job until it is reported and paid, waiting for the others, or in a meeting. The others are away.
  const coffee = onBreak(shown, now)
  const people = shown.flatMap(a => {
    const base = { key: `staff:${a.name}`, kind: 'staff', name: a.name, about: a.about }
    // It stays with the run it shows until that one is reported and paid.
    const its = byType.get(a.name)
    const r = its?.find(x => x.id === memory.shows.get(a.name)) ?? its?.[0]
    memory.shows.set(a.name, r?.id)
    const set = mine(a.name)
    if (r) return atWork(r, base, set)
    const f = { ...base, state: 'idle', last: snap.lastJobs[a.name] }
    if (set) return lookBack(f, set)
    if (!waiting.has(a.name)) return []
    const [job, waits] = waiting.get(a.name)
    return { ...f, place: coffee.names.has(a.name) ? 'cafe' : 'desk', task: job.label || job.type, waits }
  })
  const own = new Set(figureOf.keys())
  const helpers = active
    .filter(r => !figureOf.has(r))
    .map(r => atWork(r, { key: `run:${r.id}`, kind: 'helper', name: shownNames.has(r.type) ? `${r.type} ${byType.get(r.type).filter(x => !own.has(x)).indexOf(r) + 2}` : r.label || r.type, about: r.type }, backAt.get(r.id)))
  // Helpers that had left come back in for it. Their desks are gone: they only visit.
  const gone = looking.flatMap(s => s.jobs.filter(r => !figureOf.has(r) && !shownNames.has(r.type)).map(r => [r, s])).sort(([a], [b]) => b.endedAt - a.endedAt)
  const visitors = gone.slice(0, Math.max(0, VISITORS - helpers.filter(f => f.back).length)).map(([r, s]) => lookBack({ key: `run:${r.id}`, kind: 'helper', name: r.label || r.type, about: r.type, state: 'idle', task: r.label || r.type }, s))

  // Agents in the meeting room bring the CEO, unless the very tab that gave them the job waits for the user.
  const meetings = new Set([...active.filter(r => figureOf.get(r).place === 'meeting' && !figureOf.get(r).back).map(r => r.tab), ...reviews.map(([, s]) => s.jobs[0].tab)])
  if (tabs.some(t => meetings.has(t.id) && t.status !== 'waiting')) boss.place = 'meeting'

  // Whoever is away keeps the desk.
  seat(memory.desks, [...shown.map(a => `staff:${a.name}`), ...helpers.map(f => f.key)])
  for (const f of [...people, ...helpers]) f.desk = memory.desks.get(f.key)
  // The CEO keeps the chair in its office during a huddle; elsewhere everybody takes the lowest free one.
  const figures = [...(boss ? [boss] : []), ...people, ...helpers, ...visitors]
  for (const f of figures) if (f.place === 'ceo') f.seat = 0
  for (const place of ['cafe', 'meeting']) {
    const there = figures.filter(f => f.place === place)
    seat(memory[place], there.map(f => f.key))
    for (const f of there) f.seat = memory[place].get(f.key)
  }
  // The meeting room has a chair for everyone, whoever is in. It never shrinks: everything below it would jump.
  memory.chairs = Math.max(memory.chairs, figures.length - people.length + shown.length, ...[...memory.meeting.values()].map(s => s + 1))
  const seats = { ceo: 1, cafe: coffee.cups, meeting: memory.chairs }
  // HR is in every office: salaries, who calls and pays, and skills, who shows what the files say of the repository's skills.
  // Claude Code knows no such agents, so they are in no count.
  const pays = figures.some(f => f.paid)
  const reads = [snap.skills?.changed, snap.skills?.loaded].some(s => s && Math.abs(now - s.at) <= NEWS)
  const staffed = [['hr', 'Salaries', pays], ['hr-skills', 'Skills', reads]]
  figures.push(...staffed.map(([key, name, busy], seat) => ({ key, kind: 'hr', name, place: 'payroll', seat, state: busy ? 'working' : 'idle' })))

  // The office manager watches all repositories, so it is one of nobody's agents (manager.js says what it knows).
  if (snap.manager) figures.push({ key: 'manager', kind: 'manager', name: 'Manager', place: 'manager', seat: 0, state: snap.manager.calling ? 'working' : 'idle' })

  const desks = Math.max(MIN_DESKS, ...[...memory.desks.values()].map(d => d + 1))
  const plates = Array(desks).fill('')
  const away = Array(desks).fill(null) // for each desk whose owner is not in: who that is
  for (const a of shown) {
    const desk = memory.desks.get(`staff:${a.name}`)
    plates[desk] = a.name
    if (!people.some(f => f.name === a.name)) away[desk] = { name: a.name, about: a.about, last: snap.lastJobs[a.name] }
  }
  // A folder on a desk for each job its agent finished today. What agents without a desk of their own finished is only counted.
  const today = snap.doneToday ?? {}
  const piles = plates.map(name => (name && Object.hasOwn(today, name) && today[name]) || 0)
  const finished = Object.values(today).reduce((sum, n) => sum + n, 0)

  // One talk per pair of figures, for the newest exchange between them.
  const talks = new Map()
  const talk = (a, b, kind, at, keep) => {
    if (!a || !b || a === b || !(keep || recent(at))) return
    const pair = [a, b].sort().join('\n')
    if (!(talks.get(pair)?.at >= at)) talks.set(pair, { a, b, kind, at })
  }
  const present = new Set(tabs.map(t => t.id))
  const find = (who, r) => {
    if (TAB_NAMES.has(who)) return present.has(r.tab) ? 'ceo' : undefined
    const other = active.find(x => x !== r && (x.id === who || x.name === who || x.type === who || x.label === who))
    return other && figureOf.get(other).key
  }
  for (const r of active) {
    const me = figureOf.get(r).key
    if (r.state === 'done') talk(me, find('main', r), 'report', r.endedAt)
    else talk(find('main', r), me, 'job', r.startedAt)
    for (const m of r.messages) m.to ? talk(me, find(m.to, r), 'message', m.at) : talk(find(m.from, r), me, 'message', m.at)
  }

  for (const [f, s] of reviews) talk(f.key, 'ceo', 'review', s.over + MEET, true)

  // Who needs a phone for it: everybody who is not in the meeting room together. "CEO" stands beside the
  // agent the CEO talks to; everybody else on one call has the same number.
  const by = new Map(figures.map(f => [f.key, f]))
  const met = k => by.get(k).place === 'meeting'
  const peers = []
  for (const t of talks.values()) {
    if (t.a === 'ceo' || t.b === 'ceo') {
      if (!met(t.a === 'ceo' ? t.b : t.a)) t.boss = 'CEO'
    } else if (!(met(t.a) && met(t.b))) peers.push(t)
  }
  const engaged = new Set(peers.flatMap(t => [t.a, t.b]))
  for (const [r, f] of figureOf) {
    if (!f.paid || engaged.has(f.key)) continue // HR does not break into another call
    talk('hr', f.key, 'pay', pay.get(r.id), true)
    peers.push([...talks.values()].pop())
  }
  dial(peers.sort((a, b) => a.at - b.at), memory)

  const working = [...people, ...helpers].filter(f => f.state === 'working')
  return {
    repo: snap.repo,
    repos: snap.repos,
    figures,
    talks: [...talks.values()].sort((a, b) => b.at - a.at),
    desks,
    plates,
    away,
    piles,
    done: { total: finished, others: finished - piles.reduce((sum, n) => sum + n, 0) },
    seats,
    manager: snap.manager,
    limits: snap.limits, // the 5-hour and the weekly limit as the status bar read them, for the wall board
    skills: snap.skills, // for the shelf in HR's room
    hidden: staff.length - shown.length,
    counts: { working: working.length, idle: people.filter(f => f.state !== 'working' && !f.back).length, meeting: people.filter(f => f.back).length, away: staff.length - people.length, waiting: states.filter(t => t.state === 'waiting').length, tabs: tabs.length },
    review: review && { at: review.over, jobs: review.jobs.length, done: review.jobs.filter(r => r.state === 'done').length, gaps: review.jobs.filter(r => r.state !== 'done').map(r => ({ name: r.type, task: r.label || r.type })) },
    working: working.map(({ key, kind, name, about, task, tool, reporting, startedAt }) => ({ key, name, who: kind === 'helper' ? about : name, task, tool, reporting, startedAt })),
    note: !tabs.length
      ? 'No Claude Code tab is open in this repository, so nobody is in.'
      : !roster.length
        ? 'This repository has no agents of its own (.claude/agents). Helpers appear here while a tab uses them.'
        : undefined,
    warn: snap.unreadable ? `The records of ${snap.unreadable === 1 ? '1 agent' : `${snap.unreadable} agents`} cannot be read. Claude Code may have changed how it keeps them, so this picture may be wrong.` : undefined,
    at: now,
  }
}

module.exports = { BREAK, HUDDLE, MAX_STAFF, MEET, MIN_DESKS, NEWS, PAY, WAITS, buildOffice }
