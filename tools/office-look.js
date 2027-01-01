// node tools/office-look.js <this folder> <empty folder>: plays the office with made-up agents in a real browser, takes
// pictures, and fails on what the unit tests cannot see: a page error, a name nobody can read, someone walking for a talk
// that is a phone call, two ends of a call with different numbers, joy for someone who is not being paid, a cup that comes from
// nowhere, a desk that shows other work than its agent's, a name lost in the dark, a wall board that shows other limits than were read, a pile of folders that is not its agent's, a shelf in HR's room with other skills than were read, someone in the office who has nothing to do there, a size that is not the one asked for. SCALE=2: finer pictures. The page's clock stands at
// 11:00 (HOUR=22 for another); the scene `work` has hours of its own. SLOW=6: the page gets a sixth of the processor, as on a busy computer. A third argument plays one scene only: calls, back, coffee, huddle, manager, work, zoom or real. Three at a time side by side,
// each with an empty folder of its own; all of them at once are too much for `calls`, which measures two seconds.
const fs = require('fs')
const path = require('path')
const [, , X, T, only] = process.argv
const { chromium } = require(process.env.USERPROFILE + '/.claude/tools/browser-upload/node_modules/playwright-core')
const { HUDDLE, MEET, buildOffice } = require(X + '/office/model.js')
const { OfficeReader } = require(X + '/office/sources.js')
const { Manager } = require(X + '/office/manager.js')
const { pickWindows, wallBoard } = require(X + '/format.js')
const { walkFaults } = require('./walk-check.js') // this folder's, whichever version <this folder> names

const body = /<body[\s\S]*<\/main>/.exec(fs.readFileSync(X + '/office/panel.js', 'utf8'))[0]
const themes = {
  dark: { foreground: '#cccccc', descriptionForeground: '#9d9d9d', 'editor-background': '#1f1f1f', 'panel-border': '#2b2b2b', 'dropdown-background': '#313131', 'dropdown-foreground': '#cccccc', 'dropdown-border': '#3c3c3c', 'charts-green': '#89d185', 'charts-red': '#f14c4c', 'charts-yellow': '#cca700', 'charts-blue': '#3794ff' },
  light: { foreground: '#3b3b3b', descriptionForeground: '#6b6b6b', 'editor-background': '#ffffff', 'panel-border': '#e5e5e5', 'dropdown-background': '#ffffff', 'dropdown-foreground': '#3b3b3b', 'dropdown-border': '#cecece', 'charts-green': '#388a34', 'charts-red': '#e51400', 'charts-yellow': '#bf8803', 'charts-blue': '#1a85ff' },
}
for (const [t, colours] of Object.entries(themes)) {
  const vars = Object.entries({ ...colours, 'font-family': 'Segoe UI', 'font-size': '13px' }).map(([k, v]) => `--vscode-${k}:${v}`).join(';')
  fs.writeFileSync(`${T}/office-${t}.html`, `<!doctype html><html><head><meta charset=utf-8><style>:root{${vars}}</style><link rel=stylesheet href="file:///${X}/media/plan.css"><link rel=stylesheet href="file:///${X}/media/office.css"></head>${body.replace('class="office"', `class="office vscode-${t}"`)}<script>window.sent=[];window.acquireVsCodeApi=()=>({postMessage:m=>sent.push(m)})</script><script src="file:///${X}/media/office.js"></script></body></html>`)
}

const roster = ['ceo', 'code-fixer', 'code-reviewer', 'dashboard-designer', 'data-analyst', 'flutter-architect', 'flutter-frontend-designer', 'handoff-writer', 'qa-tester', 'reconciliation-expert', 'release-engineer', 'researcher'].map(name => ({ name, about: `${name} does its part`, lead: name === 'ceo' }))
const CEO = { id: 't1', title: 'Ship the release', role: 'ceo', status: 'busy', startedAt: 1 }
const NOW = 1_800_000_000_000 // a fixed minute: who has a coffee depends on the clock
const wrong = []
const check = (ok, what) => ok || wrong.push(what)
// The page reads the real clock for everything but the hour of the light, so the resets are counted from now.
const HOURS = 3600e3
const inTime = ms => new Date(Date.now() + ms).toISOString()
// Jobs finished today: three for one, one for another, twelve for a third, and four for helpers, who have no desk of their own.
const DONE = { 'code-fixer': 3, 'qa-tester': 1, 'data-analyst': 12, 'general-purpose': 4 }
const LIMITS = () => ({ five: { percent: 18, resetsAt: inTime(4.21 * HOURS) }, week: { percent: 77, resetsAt: inTime(74 * HOURS) }, at: Date.now() - 3 * 60e3 })

const SKILLS = { count: 17, changed: { name: 'ship', at: Date.now() - 50 * HOURS }, loaded: { name: 'store-checks', at: Date.now() - 4 * 60e3 } }

/** These are done with their job and wait for the others of the set: one that was given in the same moment is still going on. */
const WAIT = (o, names, long = 'general-purpose') => ({ past: names.map((n, i) => o.run(`d${i}`, n, `Part ${i + 1}`, { state: 'done', endedAt: NOW - 300e3 })), runs: long ? [o.run('long', long, 'Build the rest')] : [] })
const TEAM = roster.slice(1).map(a => a.name)

/** An office of its own clock: `look` moves the clock and gives the model for these runs. */
function office(repo = 'shop-app') {
  const memory = {}
  const o = { now: NOW, manager: { facts: [], say: 'calm', calling: false, calls: 3, tokens: 5400, limit: 60 }, limits: LIMITS(), done: DONE, skills: SKILLS }
  o.run = (id, type, label, over) => ({ id, type, label, tab: 't1', state: 'working', startedAt: o.now - 600e3, wroteAt: o.now, tool: 'Bash', messages: [], ...over })
  o.look = (ms, { runs = [], past = [], tabs = [CEO] }) => {
    o.now += ms
    return buildOffice({ repo: { key: 'k', label: repo }, repos: [{ key: 'k', label: repo, tabs: tabs.length }], roster, tabs, runs, past, lastJobs: { researcher: { label: 'Compare stores', at: NOW - 3600e3 } }, manager: o.manager, limits: o.limits, doneToday: o.done, skills: o.skills, now: o.now }, memory)
  }
  return o
}

;(async () => {
  const browser = await chromium.launch({ args: process.env.GPU === '1' ? ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist'] : [] })
  const open = async (theme, width, still, hour = +(process.env.HOUR || 11), from = browser) => {
    const p = await from.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: +process.env.SCALE || 1 })
    if (still) await p.emulateMedia({ reducedMotion: 'reduce' })
    // Only the hour the light goes by: the time itself stays right.
    await p.addInitScript(h => { Date.prototype.getHours = () => Math.floor(h); Date.prototype.getMinutes = () => Math.round((h % 1) * 60) }, hour)
    p.on('pageerror', e => wrong.push(`page error: ${e.message}`))
    p.on('console', m => m.type() === 'error' && wrong.push(`page error: ${m.text()}`))
    await p.goto(`file:///${T}/office-${theme}.html`)
    if (process.env.SLOW) await (await p.context().newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: +process.env.SLOW })
    return p
  }
  const send = (p, model) => p.evaluate(m => window.postMessage({ type: 'office', model: m }, '*'), model)
  // The browser itself refuses a picture now and then, 0.12.0's page too (1 run in 5, three scenes at once): asked once more, and said.
  const shot = (p, name) => {
    const take = () => p.screenshot({ path: `${T}/s-${name}.png`, fullPage: true })
    return take().catch(e => {
      if (!/Unable to capture screenshot/.test(e.message)) throw e
      console.log(`note: the browser refused the picture ${name}, taken again`)
      return take()
    })
  }
  const settled = async p => {
    await p.waitForFunction(() => !document.querySelector('.walking'), undefined, { timeout: 8000 })
    await p.waitForTimeout(300)
  }
  /** Who walks, who holds what phone, who is happy, and how many lines there are. */
  const see = p => p.evaluate(() => {
    const name = f => f.querySelector('.name').textContent
    const shown = n => n && getComputedStyle(n).display !== 'none'
    const figs = [...document.querySelectorAll('.fig')]
    return {
      walking: figs.filter(f => f.classList.contains('walking')).map(name),
      forCoffee: figs.filter(f => f.dataset.place === 'cafe').map(name), // on their way through the cafeteria, whatever else happens
      phones: Object.fromEntries(figs.filter(f => shown(f.querySelector('.phone'))).map(f => [name(f), f.querySelector('.phone').textContent + (shown(f.querySelector('.tag')) ? f.querySelector('.tag').textContent : '')])),
      joy: figs.filter(f => f.classList.contains('joy')).map(name),
      meeting: figs.filter(f => f.dataset.place === 'meeting').length,
      lines: document.querySelectorAll('.link').length,
      without: figs.filter(f => !f.querySelector('.phone')).length,
    }
  })
  const same = (what, got, want) => check(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`)
  /** Words nobody can read: under a cloud, a phone, another figure's head or chair, or another word. */
  const covered = async (p, where) => {
    const bad = await p.evaluate(() => {
      const hit = (a, b) => a && b && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
      const words = n => {
        if (!n?.textContent || getComputedStyle(n).display === 'none') return undefined
        const range = document.createRange()
        range.selectNodeContents(n)
        const [r, c] = [range.getBoundingClientRect(), n.getBoundingClientRect()]
        return { left: Math.max(r.left, c.left), right: Math.min(r.right, c.right), top: Math.max(r.top, c.top), bottom: Math.min(r.bottom, c.bottom) }
      }
      const box = n => {
        const r = n?.getBoundingClientRect()
        return r?.width ? r : undefined
      }
      const bad = []
      const owners = [...document.querySelectorAll('.fig'), ...document.querySelectorAll('.desk, .counter')]
      const say = document.querySelector('.say')?.getBoundingClientRect()
      const texts = owners.flatMap(o => ['.name', '.label', '.phone', '.tag'].map(q => ({ o, q, z: +o.style.zIndex, n: o.querySelector(q), r: words(o.querySelector(q)) })).filter(t => t.r))
      for (const t of texts) {
        if (hit(t.r, say)) bad.push(`${t.n.textContent} (${t.q}) by the manager's bubble`)
        for (const g of owners) {
          if (g === t.o) continue
          const over = +g.style.zIndex >= t.z
          const who = box(g.querySelector('.who'))
          const head = who && { left: who.left + 10, right: who.right - 10, top: who.top + 2, bottom: who.bottom }
          const other = texts.find(x => x.o === g && hit(t.r, x.r))
          if (other || (over && (hit(t.r, box(g.querySelector('.cloud'))) || hit(t.r, head)))) {
            bad.push(`${t.n.textContent} (${t.q}) by ${(g.querySelector('.name') ?? g.querySelector('.label')).textContent}`)
            break
          }
        }
      }
      return bad
    })
    check(!bad.length, `${where}: covered: ${bad.join('; ')}`)
  }

  /** One job after another, on the phone. */
  const calls = async (theme, width) => {
    const p = await open(theme, width)
    const o = office()
    const fixer = o.run('r1', 'code-fixer', 'Fix the sign-out leftovers', { tool: 'Edit' })
    await send(p, o.look(0, { runs: [fixer] }))
    await p.waitForTimeout(400)
    const inside = () => p.evaluate(() => [...document.querySelectorAll('.fig:is([data-kind=staff], [data-kind=helper])')].map(f => f.querySelector('.name').textContent).sort())
    same('only whoever is at work is in, and is there at once', [await inside(), (await see(p)).walking], [['code-fixer'], []])
    const empty = () => p.evaluate(() => {
      const d = [...document.querySelectorAll('.desk')].find(x => x.querySelector('.label').textContent === 'researcher')
      return [d.title.split('\n'), getComputedStyle(d.querySelector('.label')).display !== 'none', document.querySelector('#counts').textContent]
    })
    same('a desk whose owner is away', await empty(), [['researcher is away and comes in for a job or a meeting', (await empty())[0][1], 'researcher does its part'], true, '1 working10 away'])
    check(/^Last job: Compare stores, .+ ago$/.test((await empty())[0][1]), `the last job on an empty desk: ${(await empty())[0][1]}`)
    await shot(p, `1-start-${theme}`)
    const qa = o.run('r2', 'qa-tester', 'Check the sign-out', { startedAt: o.now + 100 })
    await send(p, o.look(1000, { runs: [fixer, qa] }))
    await p.waitForTimeout(500)
    let s = await see(p)
    same('a job: only whoever got it walks', s.walking, ['qa-tester'])
    const way = await p.evaluate(() => { const f = document.querySelector('.walking'); const [a, b] = [f.getBoundingClientRect(), document.querySelector('#stage').getBoundingClientRect()]; return { left: a.x - b.x, up: (b.bottom - a.y) / b.height, name: getComputedStyle(f.querySelector('.name')).display } })
    check(way.left < 120 && way.up < 0.6 && way.name === 'none', `a job: in by the gate, without a name on the way: ${JSON.stringify(way)}`)
    await settled(p)
    s = await see(p)
    same('a job by phone', [s.phones['qa-tester'], s.phones.ceo, s.lines], ['CEO', '', 0])
    await shot(p, `2-job-by-phone-${theme}`)
    const say = to => ({ at: o.now + 11e3, to })
    const busy = (id, type, messages) => o.run(id, type, `Job of ${type}`, { messages })
    const all = () => [{ ...fixer, messages: [say('release-engineer')] }, qa, busy('r3', 'dashboard-designer', [say('data-analyst')]), busy('r4', 'data-analyst', [say('flutter-architect')]), busy('r5', 'flutter-architect'), busy('r6', 'release-engineer'), busy('r7', 'reconciliation-expert', [say('main')])]
      .map(r => ({ messages: [], ...r, messages: r.messages ?? [] }))
    const talking = all()
    await send(p, o.look(11e3, { runs: talking }))
    await settled(p)
    s = await see(p)
    const n = s.phones
    same('two on one call', [n['code-fixer'], n['release-engineer']], ['1', '1'])
    same('three on one call', [n['dashboard-designer'], n['data-analyst'], n['flutter-architect']], ['2', '2', '2'])
    same('with the CEO: its name, no number, no line', [n['reconciliation-expert'], n.ceo, s.lines], ['CEO', '', 3])
    await covered(p, `calls ${theme} ${width}`)
    await shot(p, `3-calls-${theme}`)
    // A single report, and the pay for it. Two others stay at work, so no set of jobs is over.
    const ended = { ...qa, state: 'done', endedAt: o.now + 20e3 }
    await send(p, o.look(20e3, { runs: [fixer, ended] }))
    await settled(p)
    same('a report by phone', (await see(p)).phones['qa-tester'], 'CEO')
    await p.evaluate(() => {
      window.joys = {}
      new MutationObserver(l => {
        for (const { target: f } of l) {
          if (!f.classList?.contains('fig')) continue
          const j = (joys[f.querySelector('.name').textContent] ??= {})
          if (f.classList.contains('joy')) j.from ??= performance.now()
          else if (j.from) j.ms ??= Math.round(performance.now() - j.from)
        }
      }).observe(document.querySelector('#stage'), { subtree: true, attributes: true, attributeFilter: ['class'] })
    })
    await send(p, o.look(MEET + 100, { runs: [fixer, ended] }))
    await p.waitForTimeout(500)
    s = await see(p)
    same('HR calls: only the one being paid is happy', [s.joy, s.phones['qa-tester'], s.phones.Salaries, s.lines], [['qa-tester'], '1', '1', 1])
    same('nobody walks for the pay', s.walking.filter(n => !s.forCoffee.includes(n)), [])
    await shot(p, `4-salary-by-phone-${theme}`)
    await p.waitForTimeout(2200)
    const joys = await p.evaluate(() => Object.fromEntries(Object.entries(joys).filter(([, j]) => j.from).map(([k, j]) => [k, j.ms])))
    check(Object.keys(joys).length === 1 && Math.abs(joys['qa-tester'] - 2000) < 150, `two seconds of joy: ${JSON.stringify(joys)}`)
    // Paid, and nothing more to do: out by the gate. The desk keeps its plate.
    await send(p, o.look(8000, { runs: [fixer, ended] }))
    await p.waitForTimeout(300)
    same('after the pay it leaves', (await see(p)).walking, ['qa-tester'])
    await settled(p)
    same('and is away', [await inside(), await p.evaluate(() => [...document.querySelectorAll('.desk .label')].some(n => n.textContent === 'qa-tester'))], [['code-fixer'], true])
    await p.close()
    return { calls: n, joys }
  }

  /** A set of jobs is over: the team looks back, with what Claude found below the picture. */
  const lookBack = async (theme, width) => {
    const p = await open(theme, width)
    const o = office()
    const past = [o.run('p1', 'code-fixer', 'Fix the sign-out leftovers', { state: 'done', endedAt: NOW - 200e3 }), o.run('p2', 'general-purpose', 'Look up the store rules', { state: 'stopped', endedAt: NOW - 150e3 }), o.run('p3', 'data-analyst', 'Count the sign-outs', { state: 'done', endedAt: NOW - 130e3 })]
    const last = o.run('p4', 'qa-tester', 'Check the sign-out', { state: 'done', endedAt: NOW })
    await send(p, o.look(1000, { past, runs: [last] }))
    await settled(p)
    const m = o.look(MEET, { past, runs: [last] })
    m.review.found = { state: 'done', gaps: ['qa-tester: the sign-out was not tried without a connection.', 'code-fixer: calls the second leftover “for later”, nobody took it up.'], calls: 3, tokens: 14210, limit: 20 }
    await send(p, m)
    await p.waitForTimeout(700)
    const walking = (await see(p)).walking.sort()
    same('the team walks to the huddle', walking, ['Look up the store rules', 'ceo', 'code-fixer', 'data-analyst', 'qa-tester'])
    await settled(p)
    const s = await see(p)
    same('face to face: no phones, no lines', [s.phones, s.lines, s.meeting, s.joy], [{}, 0, 5, []])
    same('and the top says so', await p.evaluate(() => [...document.querySelectorAll('.count')].map(n => n.textContent)), ['0 working', '3 in the meeting', '8 away'])
    await covered(p, `look back ${theme} ${width}`)
    await shot(p, `5-look-back-${theme}`)
    await send(p, o.look(HUDDLE, { past, runs: [last] }))
    // Who is happy is read in the same look that finds them: asked a moment later, the two seconds can be over.
    const happy = await p.waitForFunction(() => { const n = [...document.querySelectorAll('.joy .name')].map(e => e.textContent); return n.length && n }, undefined, { timeout: 8000 })
    same('then the pay, once back at the desk', await happy.jsonValue(), ['qa-tester'])
    await settled(p)
    same('and the others, who had been paid, have left', await p.evaluate(() => [...document.querySelectorAll('.fig:is([data-kind=staff], [data-kind=helper])')].map(f => f.querySelector('.name').textContent)), ['qa-tester'])
    const words = await p.evaluate(() => document.querySelector('#set').textContent)
    const why = async found => {
      await send(p, { ...m, review: { ...m.review, found } })
      return p.evaluate(() => new Promise(done => setTimeout(() => done(document.querySelector('#gaps').textContent), 100)))
    }
    for (const state of ['old', 'off', 'limit', 'soon', 'thinking']) check((await why({ state, calls: 0, tokens: 0, limit: 20 })).length > 10, `no reason given for: ${state}`)
    check(/set of 4 jobs.*3 finished.*Not finished: general-purpose \(Look up the store rules\)/.test(words), `the words: ${words}`)
    await p.close()
  }

  /** Everyone is given a job at once: every chair at the table and the back rows. Then they look back, and are paid. */
  const huddle = async (theme, width, still) => {
    const p = await open(theme, width, still)
    const o = office()
    const names = [...roster.slice(1).map(a => a.name), 'general-purpose', 'general-purpose', 'Explore', 'Plan', 'general-purpose', 'Explore']
    const all = over => names.map((n, i) => o.run(`h${i}`, n, `Job ${i + 1}`, over))
    await send(p, o.look(1000, { runs: all({ startedAt: NOW }) }))
    await p.waitForTimeout(500)
    await settled(p)
    same('everyone at the huddle', (await see(p)).meeting, 18)
    await covered(p, `huddle ${theme} ${width}`)
    await shot(p, `6-huddle-${theme}`)
    if (still) {
      const done = all({ state: 'done', startedAt: NOW, endedAt: NOW + 60e3 })
      await send(p, o.look(60e3, { runs: done }))
      await send(p, o.look(MEET, { runs: done })) // the look back
      await send(p, o.look(HUDDLE, { runs: done }))
      await p.waitForTimeout(500)
      const s = await see(p)
      same('four on the line with HR', [s.joy.length, s.lines, s.meeting], [4, 4, 0])
      await covered(p, `pay ${theme} ${width}`)
      await shot(p, `7-pay-${theme}`)
      await p.setViewportSize({ width: 640, height: 900 })
      await p.waitForTimeout(400)
      check((await p.evaluate(() => document.querySelectorAll('.floor').length)) === 1, 'one floor after a resize')
      await shot(p, '8-narrow')
    }
    await p.close()
  }

  /** Someone goes for a coffee: up with their back to us, to the machine, a cup made there, and only then to their place to drink it. */
  const fetch = async (theme, hour) => {
    const p = await open(theme, 960, false, hour)
    const o = office()
    const team = WAIT(o, TEAM)
    await send(p, o.look(0, team))
    await p.waitForTimeout(300)
    await p.evaluate(() => {
      window.trail = {}
      const step = () => {
        const floor = document.querySelector('#stage').getBoundingClientRect()
        for (const f of document.querySelectorAll('.fig')) {
          const shown = q => getComputedStyle(f.querySelector(q)).display !== 'none'
          const at = f.querySelector('.person').getBoundingClientRect()
          const now = { t: performance.now(), at: document.timeline.currentTime, x: at.x + 24 - floor.x, y: at.bottom - floor.y, walks: f.classList.contains('walking'), waits: f.classList.contains('queueing'), named: shown('.name'), back: shown('.nape'), cup: shown('.drink'), brews: f.classList.contains('brewing'), pours: getComputedStyle(document.querySelector('.pour')).display !== 'none', place: f.dataset.place }
          ;(trail[f.querySelector('.name').textContent] ??= []).push(now)
        }
        window.filming = requestAnimationFrame(step)
      }
      step()
    })
    const stage = await p.locator('#stage').boundingBox()
    const cafe = name => p.screenshot({ path: `${T}/s-${name}-${theme}.png`, clip: { x: stage.x + 160, y: stage.y, width: 260, height: 250 } })
    // Pictures only. On a busy computer the moment can be over before one is taken: that is said, and is no fault of the
    // page. Whether each moment was there is judged below, from every frame the page itself kept.
    const moment = async (what, selector, wait, take) => {
      const there = await p.waitForSelector(selector, { state: 'attached', timeout: 5000 }).catch(e => { if (e.name !== 'TimeoutError') throw e })
      if (!there) return console.log(`note: no ${theme} picture of ${what}, the moment was over`)
      await p.waitForTimeout(wait)
      await take()
    }
    const shots = async () => {
      await moment('someone walking up', '.walking[data-way=up]', 500, () => p.locator('#stage').screenshot({ path: `${T}/s-11-up-${theme}.png` }))
      await moment('the machine', '.brewing', 400, () => cafe('12-machine'))
      await moment('someone with a cup', '.served.walking', 150, () => cafe('13-with-a-cup'))
    }
    await send(p, o.look(3 * 60e3, team)) // three minutes later all the drinkers are others: a queue
    await shots()
    await p.waitForFunction(() => !document.querySelector('.walking, .queueing'), undefined, { timeout: 25000 })
    const trail = await p.evaluate(() => (cancelAnimationFrame(filming), trail))
    const goers = Object.entries(trail).filter(([, t]) => t[0].place !== 'cafe' && t.at(-1).place === 'cafe')
    check(goers.length >= 2, `coffee: ${goers.length} went for one`)
    for (const [name, t] of goers) {
      const first = t.findIndex(s => s.cup)
      const made = t.filter(s => s.brews)
      check(first > 0 && made.length && made[0].t < t[first].t, `coffee: ${name} has a cup before it was made`)
      const ms = made.length ? made.at(-1).t - made[0].t : 0
      check(Math.abs(ms - 2600) < 250 && made.every(s => s.back && s.pours && !s.walks), `coffee: ${name} at the machine for ${Math.round(ms)} ms`)
      check(t.some(s => s.cup && s.walks), `coffee: ${name} does not carry the cup from the machine`)
      check(!t.at(-1).back && t.at(-1).cup, `coffee: ${name} does not face us with a cup at the end`)
    }
    // No name on the way to the machine, in the line, or on the way back to a desk: names lay over each other there. The desk keeps it, and whoever stands in the
    // cafeteria with a cup shows it again.
    const backers = Object.entries(trail).filter(([, t]) => t[0].place === 'cafe' && t.at(-1).place === 'desk')
    check(backers.length >= 2, `coffee: ${backers.length} came back from one`)
    for (const [name, t] of [...goers, ...backers]) {
      const named = t.filter(s => (s.walks || s.waits) && s.named).length
      check(!named, `coffee ${theme}: ${name} shows a name on the way in ${named} of ${t.filter(s => s.walks || s.waits).length} pictures`)
    }
    for (const [name, t] of goers) check(t.at(-1).named, `coffee ${theme}: ${name} stands in the cafeteria without a name`)
    const plates = await p.evaluate(() => [...document.querySelectorAll('.desk .label')].filter(n => getComputedStyle(n).display !== 'none').map(n => n.textContent))
    for (const [name] of [...goers, ...backers]) check(plates.includes(name), `coffee ${theme}: no name on the desk of ${name}`)
    // Who shows the wrong side on the way: judged by tools/walk-check.js, which says why a slow page is not blamed for the tool's own reading.
    const { up, faults } = walkFaults(trail)
    for (const fault of faults) check(false, `coffee ${theme} at ${hour ?? +(process.env.HOUR || 11)}:00: ${fault}`)
    check(up > 20, `coffee ${theme} at ${hour ?? +(process.env.HOUR || 11)}:00: only ${up} pictures of someone walking up, too few to judge`)
    await p.close()
  }

  /** The manager: a bubble that can be read, at every width and with the longest answer. */
  const manager = async (theme, width) => {
    const p = await open(theme, width)
    const o = office()
    const runs = [o.run('r1', 'code-fixer', 'Fix the sign-out leftovers'), o.run('r2', 'qa-tester', 'Check the sign-out'), o.run('r3', 'data-analyst', 'Count', { messages: [{ at: NOW, to: 'flutter-architect' }] }), o.run('r4', 'flutter-architect', 'Draw')]
    const play = async (manager, name) => {
      o.manager = { facts: [], say: 'calm', calling: false, calls: 3, tokens: 5400, limit: 60, ...manager }
      await send(p, o.look(0, { runs }))
      await p.waitForTimeout(250)
      await covered(p, `manager ${name} ${theme} ${width}`)
      const got = await p.evaluate(() => {
        const [say, words, fig, stage] = ['.say', '.say .words', '.fig[data-kind=manager]', '#stage'].map(q => document.querySelector(q))
        const [b, w, s] = [say, words, stage].map(n => n.getBoundingClientRect())
        const top = document.elementFromPoint(w.x + w.width / 2, w.y + 6)
        // How much wider than its widest line the bubble is, whether its last line is whole, and whether it leaves the meeting room's doorway free: the third door.
        const range = document.createRange()
        range.selectNodeContents(words)
        const lines = [...range.getClientRects()].filter(r => r.top < w.bottom - 4)
        const when = document.createRange()
        when.selectNodeContents(say.querySelector('.when'))
        const wide = Math.max(...lines.map(r => r.right), when.getBoundingClientRect().right) - Math.min(...lines.map(r => r.left))
        const gaps = [...document.querySelectorAll('.floor .pane')].map(n => n.getBoundingClientRect()).sort((a, b) => a.x - b.x)
        const [counter, body] = [document.querySelector('.counter'), fig.querySelector('.person')].map(n => n.getBoundingClientRect())
        return { spare: Math.round(b.width - wide), cutLine: Math.round(w.height) % 15, high: Math.round(b.height), sticksOut: Math.round(when.getBoundingClientRect().bottom - b.bottom), door: b.left > gaps[5].x - 1 || b.right < gaps[4].right ? 'free' : 'covered',
          seat: [document.querySelector('.counter .label').textContent, getComputedStyle(fig.querySelector('.name')).display, counter.top < body.bottom - 12 && counter.left < body.left && counter.right > body.right ? 'behind the counter' : 'standing', document.querySelectorAll('.counter').length],  text: words.textContent, when: say.querySelector('.when').textContent, lit: fig.dataset.lit, inside: b.left >= s.left && b.right <= s.right && b.top >= s.top && w.bottom <= b.bottom, whole: words.scrollHeight <= words.clientHeight + 1, seen: say.contains(top), below: document.querySelector('#manager').textContent, counts: document.querySelector('#counts').textContent }
      })
      check(got.inside && got.seen, `manager ${name} ${width}: the bubble is cut or covered`)
      check(got.spare <= (got.whole ? 30 : 60) && !got.cutLine && got.sticksOut < 0 && got.high <= 72, `manager ${name} ${width}: the bubble does not fit its words: ${JSON.stringify([got.spare, got.cutLine, got.sticksOut, got.high])}`)
      same(`manager ${name} ${width}: the seat`, got.seat, ['Manager', 'none', 'behind the counter', 1])
      check(/4 working/.test(got.counts), `manager: counted as an agent: ${got.counts}`)
      await p.screenshot({ path: `${T}/s-14-manager-${name}-${theme}-${width}.png`, fullPage: true })
      return got
    }
    let g = await play({}, 'calm')
    same('manager calm', [g.text, g.when, g.lit, g.whole, width < 800 || g.door], ['Nobody waits for you, and no agent is silent or failed.', 'now', 'off', true, width < 800 || 'free'])
    const facts = [{ kind: 'waits', repo: 'shop-app', who: 'Ship the release', needs: 'a permission' }, { kind: 'silent', repo: 'site', who: 'fixer', task: 'Mend the menu', since: Date.now() - 12 * 60e3 }, { kind: 'lost', repo: 'site', who: 'writer', task: 'Texts', since: Date.now() }]
    g = await play({ facts, say: 'facts', calling: true }, 'facts')
    check(g.lit === 'on' && /And 1 more\.$/.test(g.text) && /site: writer did not finish “Texts”/.test(g.below), `manager facts: ${JSON.stringify(g)}`)
    const long = `${'In shop-app two agents may be on the same job, the check of the sign-out. '.repeat(5)}`.slice(0, 299) + '…'
    g = await play({ say: 'word', word: { text: long, at: Date.now() - 4 * 60e3 } }, 'long')
    check(g.when === '4 min ago' && g.below.includes(long) && /3 of 60 questions/.test(g.below), `manager long: ${JSON.stringify(g)}`)
    o.manager = undefined
    await send(p, o.look(0, { runs }))
    await settled(p)
    same('manager switched off', await p.evaluate(() => [document.querySelectorAll('.say, .counter, .fig[data-kind=manager]').length, document.querySelector('#manager').hidden]), [0, true])
    await p.close()
  }

  /** Each desk shows what its agent does and nobody else's; the light goes by the clock, and every name can be read in it. */
  const work = async (theme, hour, still) => {
    const where = `work ${theme} ${hour}:00`
    const p = await open(theme, 1000, still, hour)
    const o = office()
    const tools = { 'code-fixer': 'Edit', 'code-reviewer': 'Read', 'data-analyst': 'Bash', 'flutter-architect': 'Grep', 'qa-tester': undefined, 'release-engineer': 'mcp__site__open', 'reconciliation-expert': 'PowerShell' }
    const runs = Object.entries(tools).map(([name, tool], i) => o.run(`w${i}`, name, `Job of ${name}`, { tool }))
    // The rest of the team is done with its part and waits.
    const { past } = WAIT(o, TEAM.filter(n => !(n in tools)), false)
    await send(p, o.look(0, { runs, past }))
    // What appears is moved and faded in. A busy computer starts that late: wait for the end of it, not for a time.
    const ready = async () => {
      await p.waitForTimeout(150)
      await p.waitForFunction(() => !document.getAnimations().some(a => a.animationName === 'lift' || a.transitionProperty), undefined, { timeout: 10_000 })
    }
    await ready()
    const props = () => p.evaluate(() => {
      const shown = n => { const s = n && getComputedStyle(n); return !!s && s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.9 }
      const out = {}
      for (const f of document.querySelectorAll('.fig')) out[f.querySelector('.name').textContent] = ['book', 'lens', 'muse'].filter(c => shown(f.querySelector(`.${c}`)))
      for (const d of document.querySelectorAll('.desk:not(.boss)')) {
        const name = d.querySelector('.label').textContent
        const open = d.querySelector('.lid').getBoundingClientRect().height > 8
        if (name && open) (out[name] ??= []).push(shown(d.querySelector('.page')) ? 'page' : 'term')
        if (name && !d.querySelector('.computer')) (out[name] ??= []).push('no laptop')
      }
      return Object.fromEntries(Object.entries(out).filter(([, v]) => v.length))
    })
    const want = { 'code-fixer': ['page'], 'code-reviewer': ['book'], 'data-analyst': ['term'], 'flutter-architect': ['lens'], 'qa-tester': ['muse'], 'reconciliation-expert': ['term'] }
    const sorted = x => Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
    same(`${where}: what each desk shows`, sorted(await props()), sorted(want))
    // The wall board: the two limits as bars with their numbers, the same in its tooltip and in words below the picture. It follows a new reading
    // without the floor being drawn again, and says so when there is none.
    const wall = async limits => {
      if (limits !== 'as it is') {
        o.limits = limits
        await send(p, o.look(0, { runs, past }))
        await p.waitForTimeout(120)
      }
      return p.evaluate(() => {
        const g = document.querySelector('.floor .board')
        const r = g.getBoundingClientRect()
        const share = k => +(g.querySelector(`.b-row.${k} .b-used`).getAttribute('width') / g.querySelector(`.b-row.${k} .b-rail`).getAttribute('width')).toFixed(2)
        const said = n => (getComputedStyle(n).display !== 'none' && getComputedStyle(n.parentNode).display !== 'none' ? n.textContent : '')
        const [red, green, blue] = getComputedStyle(g.querySelector('.b-used')).fill.match(/\d+/g).map(Number)
        return { shares: [share('five'), share('week')], numbers: [...g.querySelectorAll('.b-num')].map(said), none: said(g.querySelector('.b-none')), tip: g.querySelector('title').textContent, below: document.querySelector('#limits').textContent,
          hovered: g.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), blue: blue > red + 40 && blue > green + 20, sameFloor: (window.floor0 ??= document.querySelector('.floor')) === document.querySelector('.floor'), inside: r.left >= document.querySelector('#stage').getBoundingClientRect().left && r.top >= document.querySelector('#stage').getBoundingClientRect().top }
      })
    }
    let b = await wall('as it is')
    same(`${where}: the wall board`, [b.shares, b.numbers, b.none], [[0.18, 0.77], ['18%', '77%'], ''])
    check(b.tip === b.below && /^Your limits, read 3 min ago: 5-hour 18% used, resets in 4 h 1\d min\. Weekly 77% used, resets in 3 days\.$/.test(b.below), `${where}: the limits in words: "${b.below}", in the tooltip: "${b.tip}"`)
    check(b.hovered && b.blue && b.inside, `${where}: the wall board is covered, outside the picture, or its bars are in a colour that means a state: ${JSON.stringify(b)}`)
    b = await wall({ five: { percent: 104 }, week: { percent: 77, resetsAt: inTime(-60e3) }, at: Date.now() })
    same(`${where}: over the limit, and after a reset`, [b.shares, b.numbers, b.sameFloor], [[1, 0], ['104%', '0%'], true])
    // Near a limit: the time to the reset beside the number from 80%, a dark row with white text from 90%, bars of one length, no word over a bar.
    const near = async (five, week, name) => {
      await wall({ five: { percent: five, resetsAt: inTime(1.34 * HOURS) }, week: { percent: week, resetsAt: inTime(51.5 * HOURS) }, at: Date.now() })
      const got = await p.evaluate(() => {
        const g = document.querySelector('.floor .board')
        const lum = c => c.match(/\d+/g).slice(0, 3).map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
        const inner = g.querySelector('.dusk').getBoundingClientRect()
        return [...g.querySelectorAll('.b-row')].map(r => {
          const [rail, used, num, band] = ['.b-rail', '.b-used', '.b-num', '.b-band'].map(q => r.querySelector(q))
          const dark = getComputedStyle(band).display !== 'none'
          const [red, green, blue] = getComputedStyle(used).fill.match(/\d+/g).map(Number)
          const [a, b] = [lum(getComputedStyle(num).fill), dark ? lum(getComputedStyle(band).fill) : lum('rgb(243, 245, 248)')]
          return { text: num.textContent, dark, rail: rail.getAttribute('width'), clear: num.getBoundingClientRect().left - rail.getBoundingClientRect().right >= 3 && num.getBoundingClientRect().right <= inner.right, blue: blue > red + 40 && blue > green + 20, contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 7 }
        })
      })
      const row = (text, dark) => ({ text, dark, rail: got[0].rail, clear: true, blue: true, contrast: true })
      if (name) await p.screenshot({ path: `${T}/s-18-board-${name}-${theme}-${hour}.png`, clip: await p.evaluate(() => { const r = document.querySelector('.floor .board').getBoundingClientRect(); return { x: r.x - 14, y: r.y - 6, width: r.width + 28, height: r.height + 14 } }) })
      const time = (n, t) => (n >= 80 ? `${n}% ↻${t}` : `${n}%`)
      same(`${where}: the board at ${five}% and ${week}%`, got, [row(time(five, '1h21m'), five >= 90), row(time(week, '2d3h'), week >= 90)])
      check(+got[0].rail >= 30, `${where}: the bars are only ${got[0].rail} long`)
    }
    await near(94, 82, 'near')
    await near(100, 100, 'full')
    await near(79, 89)
    b = await wall(undefined)
    same(`${where}: no reading`, [b.numbers, b.none, /^No reading of your limits yet/.test(b.below), b.tip === b.below], [['', ''], 'no reading yet', true, true])
    await p.locator('#stage').screenshot({ path: `${T}/s-17-no-reading-${theme}-${hour}.png`, clip: undefined })
    b = await wall(LIMITS())
    same(`${where}: the wall board again`, [b.shares, b.sameFloor], [[0.18, 0.77], true])
    // The folders: one for each job its agent finished today, five at most and then the number, in the place of the cup or the plant; said in the
    // desk's tooltip and below the picture. They follow the count without the desks being built again.
    const piles = async done => {
      if (done) {
        o.done = done
        await send(p, o.look(0, { runs, past }))
        await p.waitForTimeout(120)
      }
      return p.evaluate(() => {
        const shown = n => !!n && getComputedStyle(n).display !== 'none'
        const desks = [...document.querySelectorAll('.desk:not(.boss)')]
        window.desks0 ??= desks
        const out = { below: document.querySelector('#done').hidden ? '' : document.querySelector('#done').textContent, same: desks.length === desks0.length && desks.every((d, i) => d === desks0[i]), colours: new Set() }
        for (const d of desks) {
          const name = d.querySelector('.label').textContent
          const folders = [...d.querySelectorAll('.pile .folder')]
          for (const f of folders) out.colours.add(getComputedStyle(f.querySelectorAll('rect')[1]).fill)
          const r = folders[0]?.getBoundingClientRect()
          if (name && (folders.length || /finished today/.test(d.title))) out[name] = [folders.length, d.querySelector('.tally-n')?.textContent ?? '', shown(d.querySelector('.thing')) ? 'and the thing' : '', /\n(.+ finished today, in the open tabs)$/.exec(d.title)?.[1] ?? '', r && d.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) ? 'seen' : 'covered']
        }
        out.stateColours = [...out.colours].filter(c => { const [r, g, b] = c.match(/\d+/g).map(Number); return !(b > r && b >= g - 10) })
        delete out.colours
        return out
      })
    }
    let d = await piles()
    same(`${where}: the folders`, d, { below: 'Finished today, in the open tabs: 20 jobs. code-fixer 3, data-analyst 12, qa-tester 1, other agents 4.', same: true, 'code-fixer': [3, '', '', '3 jobs finished today, in the open tabs', 'seen'], 'data-analyst': [5, '12', '', '12 jobs finished today, in the open tabs', 'seen'], 'qa-tester': [1, '', '', '1 job finished today, in the open tabs', 'seen'], stateColours: [] })
    d = await piles({ 'code-fixer': 4, 'flutter-architect': 6 })
    same(`${where}: the folders follow the count`, d, { below: 'Finished today, in the open tabs: 10 jobs. code-fixer 4, flutter-architect 6.', same: true, 'code-fixer': [4, '', '', '4 jobs finished today, in the open tabs', 'seen'], 'flutter-architect': [5, '6', '', '6 jobs finished today, in the open tabs', 'seen'], stateColours: [] })
    d = await piles({})
    same(`${where}: no job finished today`, [d.below, Object.keys(d).length, await p.evaluate(() => [...document.querySelectorAll('.desk:not(.boss) .thing')].every(n => getComputedStyle(n).display !== 'none'))], ['', 3, true])
    await piles(DONE)
    // HR's room: two desks with their plates, and on the wall a book for each skill with the number beside it, the same in words below. When a skill was changed or
    // loaded a moment ago, skills reads one; salaries has nothing to do with it. The shelf follows without the floor being drawn again.
    const hr = async skills => {
      o.skills = skills
      await send(p, o.look(0, { runs, past }))
      await p.waitForTimeout(120)
      await ready()
      return p.evaluate(() => {
        const shown = n => !!n && getComputedStyle(n).display !== 'none' && +getComputedStyle(n).opacity > 0.9
        const figs = [...document.querySelectorAll('.fig[data-place=payroll]')].sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
        const plates = [...document.querySelectorAll('.desk.hrdesk .label')].map(n => [n.textContent, n.getBoundingClientRect()])
        const [shelf, below] = [document.querySelector('.floor .shelf'), document.querySelector('#skills')]
        const wood = shelf.querySelector('.wood').getBoundingClientRect()
        const spines = [...shelf.querySelectorAll('.books rect:nth-child(odd)')].map(n => n.getBoundingClientRect())
        return { plates: plates.map(([t]) => t), apart: plates.every(([, r], i) => !i || r.left > plates[i - 1][1].right + 8), dots: figs.map(f => f.dataset.lit), holds: figs.map(f => ['book', 'cash', 'handy'].filter(c => shown(f.querySelector(`.${c}`))).join()), books: spines.length, onTheShelf: spines.every(r => r.left > wood.left && r.right < wood.right && r.bottom <= wood.bottom),
          number: document.querySelector('.floor .skills-n').textContent, tip: shelf.querySelector('title').textContent === below.textContent && figs[1].title.startsWith(below.textContent), below: below.hidden ? '' : below.textContent, sameFloor: window.floor0 === document.querySelector('.floor') }
      })
    }
    const room = (over = {}) => ({ plates: ['Salaries', 'Skills'], apart: true, dots: ['off', 'off'], holds: ['', ''], books: 12, onTheShelf: true, number: '17 skills', tip: true, below: 'Skills: this repository has 17 of its own, the last one changed 2 days ago (ship). Last loaded by an open tab today: store-checks, 4 min ago.', sameFloor: true, ...over })
    same(`${where}: HR's room`, await hr(SKILLS), room())
    const readsNow = { dots: ['off', 'on'], holds: ['', 'book'] }
    same(`${where}: a skill was just added`, await hr({ count: 3, changed: { name: 'new-one', at: o.now } }), room({ ...readsNow, books: 3, number: '3 skills', below: 'Skills: this repository has 3 of its own, the last one changed under 1 min ago (new-one). No open tab has loaded one today.' }))
    await p.locator('#stage').screenshot({ path: `${T}/s-19-skills-${theme}-${hour}.png` })
    same(`${where}: no skills`, await hr({ count: 0 }), room({ books: 0, number: 'no skills', below: 'Skills: this repository has none of its own (.claude/skills). No open tab has loaded one today.' }))
    await hr(SKILLS)
    // Glass towards the corridor for the three rooms: two panes each, beside the door, with the room's own floor seen through them and no plaster left there.
    const glass = await p.evaluate(() => [...document.querySelectorAll('.floor .pane')].map(pane => {
      const r = pane.getBoundingClientRect()
      const under = document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).filter(e => e.closest('.floor')).map(e => e.getAttribute('class') ?? '')
      return [under.find(c => /^room /.test(c)) ?? 'no floor', under.includes('plaster') ? 'plaster' : 'clear', r.width > 20 && r.height >= 12 ? 'a pane' : 'a sliver']
    }).sort())
    same(`${where}: glass walls`, glass, ['room cafe', 'room cafe', 'room ceo', 'room ceo', 'room meeting', 'room meeting'].map(room => [room, 'clear', 'a pane']))

    // Soft shadows: what lies under a thing and what a wall casts starts no darker than a third and thins out towards its rim, so the rim is no line.
    const shadows = await p.evaluate(() => ['o-drop', 'o-cast'].map(id => {
      const stops = [...document.querySelectorAll(`#${id} stop`)].map(s => [+s.getAttribute('offset'), +s.getAttribute('stop-opacity')])
      const steps = stops.slice(1).map(([at, dark], i) => (stops[i][1] - dark) / (at - stops[i][0]))
      return [id, stops[0][1] <= 0.34 ? 'not dark' : `starts at ${stops[0][1]}`, stops.at(-1)[1] === 0 ? 'ends clear' : 'ends dark',
        steps.every(s => s > 0) && steps.at(-1) < Math.max(...steps) / 1.5 ? 'thins out' : `ends in a rim (${steps.map(s => s.toFixed(2)).join(', ')})`]
    }))
    same(`${where}: soft shadows`, shadows, ['o-drop', 'o-cast'].map(id => [id, 'not dark', 'ends clear', 'thins out']))
    // The light: over those at work, and only when it is dark.
    const lights = await p.evaluate(() => ({ dark: +getComputedStyle(document.body).getPropertyValue('--dark'), on: [...document.querySelectorAll('.pool')].filter(e => +getComputedStyle(e).opacity > 0.05).map(e => e.dataset.for) }))
    const night = hour >= 20 || hour < 5
    check(night ? lights.dark === 1 : hour > 8 && hour < 16 ? lights.dark === 0 : lights.dark > 0 && lights.dark < 1, `${where}: dark is ${lights.dark}`)
    if (night || !lights.dark) same(`${where}: lights over desks`, lights.on.filter(k => k.startsWith('desk')).length, night ? 7 : 0)
    await covered(p, where)
    await shot(p, `15-work-${theme}-${hour}`)
    // How well the names stand out: their colour against what lies behind them, the words themselves taken away.
    const words = await p.evaluate(() => [...document.querySelectorAll('.desk .label, .counter .label, .floor .sign, .floor .chalk, .fig .name')].filter(n => n.textContent && getComputedStyle(n).display !== 'none').map(n => {
      const range = document.createRange()
      range.selectNodeContents(n)
      const r = range.getBoundingClientRect()
      const s = getComputedStyle(n)
      return r.width && { text: n.textContent, colour: n.namespaceURI.endsWith('svg') ? s.fill : s.color, x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height }
    }).filter(Boolean))
    const hidden = await p.addStyleTag({ content: '.desk .label, .counter .label, .fig .name { color: transparent !important } .floor .sign, .floor .chalk { fill: transparent !important }' })
    const bare = (await p.screenshot({ fullPage: true })).toString('base64')
    await hidden.evaluate(n => n.remove())
    const poor = await p.evaluate(async ({ bare, words }) => {
      const img = new Image()
      img.src = `data:image/png;base64,${bare}`
      await img.decode()
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
      const g = c.getContext('2d', { willReadFrequently: true })
      g.drawImage(img, 0, 0)
      const k = img.width / document.documentElement.clientWidth
      const rgb = colour => { g.fillStyle = colour; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3) }
      const lum = v => v.map(x => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0)
      return words.map(w => {
        const d = g.getImageData(Math.round(w.x * k), Math.round(w.y * k), Math.max(1, Math.round(w.w * k)), Math.max(1, Math.round(w.h * k))).data
        const sum = [0, 0, 0]
        for (let i = 0; i < d.length; i += 4) for (const j of [0, 1, 2]) sum[j] += d[i + j]
        const [a, b] = [lum(sum.map(x => x / (d.length / 4))), lum(rgb(w.colour))]
        return { text: w.text, contrast: +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(1) }
      }).sort((a, b) => a.contrast - b.contrast)
    }, { bare, words })
    console.log(`${where}: ${words.length} names, signs and numbers, the faintest ${JSON.stringify(poor[0])}`)
    check(poor[0].contrast >= 4.5, `${where}: hard to read: ${JSON.stringify(poor.filter(w => w.contrast < 4.5))}`)
    // Another tool, then a talk: the picture follows at once, and on the phone no hand is left for a book.
    const next = runs.map(r => (r.type === 'data-analyst' ? { ...r, tool: 'Read', messages: [{ at: o.now + 1000, to: 'code-reviewer' }] } : r))
    await send(p, o.look(1000, { runs: next, past }))
    await ready()
    let now = await props()
    same(`${where}: on the phone`, [now['data-analyst'], now['code-reviewer']], [undefined, undefined])
    await send(p, o.look(MEET + 1000, { runs: next, past }))
    await ready()
    now = await props()
    same(`${where}: from a command to a file`, [now['data-analyst'], now['code-reviewer']], [['book'], ['book']])
    // A helper comes in by the gate: its desk stays dark and shut until it sits there.
    const all = still ? next : [...next, o.run('w9', 'Explore', 'Look around', { startedAt: o.now - 60e3 })]
    if (!still) {
      await send(p, o.look(1000, { runs: all, past }))
      await p.waitForTimeout(300)
      const desk = () => p.evaluate(() => { const d = [...document.querySelectorAll('.desk')].find(x => x.querySelector('.label').textContent === 'Look around'); return [d?.classList.contains('on'), d?.dataset.act] })
      same(`${where}: nobody there yet`, await desk(), [false, ''])
      await settled(p)
      same(`${where}: now at work`, await desk(), [true, 'run'])
    }
    // By night the only tab waits for you: its CEO stands in the light, like whoever is in a room that is lit. Only those who sit idle at a desk are in the dark.
    if (night) {
      o.manager = { ...o.manager, say: 'facts', facts: [{ kind: 'waits', repo: 'shop-app', who: CEO.title, needs: 'a permission' }] }
      await send(p, o.look(1000, { runs: all, past, tabs: [{ ...CEO, status: 'waiting', waitingFor: 'permission prompt' }] }))
      await settled(p)
      await ready()
      const seen = await p.evaluate(() => {
        const dim = f => getComputedStyle(f.querySelector('.person')).filter !== 'none'
        const figs = [...document.querySelectorAll('.fig')]
        const ceo = figs.find(f => f.dataset.place === 'ceo')
        return {
          ceo: [ceo.dataset.state, dim(ceo) ? 'dimmed' : 'bright', +getComputedStyle(document.querySelector('.pool[data-for="ceo:0"]')).opacity > 0.05 ? 'light on' : 'light off'],
          dimmedInTheLight: figs.filter(f => ['cafe', 'meeting'].includes(f.dataset.place) && dim(f)).map(f => f.querySelector('.name').textContent),
          inTheCafe: figs.filter(f => f.dataset.place === 'cafe').length > 0,
          idleAtDesks: [...new Set(figs.filter(f => f.dataset.place === 'desk' && f.dataset.lit === 'off').map(f => (dim(f) ? 'dimmed' : 'bright')))],
        }
      })
      same(`${where}: who is in the dark`, seen, { ceo: ['waiting', 'bright', 'light on'], dimmedInTheLight: [], inTheCafe: true, idleAtDesks: ['dimmed'] })
      await shot(p, `16-waits-at-night-${theme}`)
    }
    await p.close()
  }

  /** The repositories with an open tab on this computer, whatever they are. */
  const real = async (theme, n, width) => {
    const reader = new OfficeReader()
    const repo = reader.snapshot().repos.filter(r => r.tabs)[n]
    if (!repo) return console.log(`no open tab for picture ${n + 1} of a real office`)
    const p = await open(theme, width)
    let read
    try {
      read = JSON.parse(fs.readFileSync(process.env.USERPROFILE + '/.claude/usage-meter/latest.json', 'utf8'))
    } catch {}
    // As in the tab: the first picture from the end of the records, then today's earlier part, read back a piece at a time.
    const memory = {}
    const jobs = { first: 0, then: 0 }
    let looks = 0
    for (const k of ['first', 'then']) {
      const snap = reader.snapshot({ pick: repo.key })
      jobs[k] = Object.values(snap.doneToday).reduce((sum, n) => sum + n, 0)
      await send(p, buildOffice({ ...snap, manager: new Manager({ dir: `${T}/no-calls` }).look(reader.everyone(), { limit: 0 }), limits: wallBoard(read && { windows: pickWindows(read, undefined), fileAt: read.at }) }, memory))
      while (k === 'first' && ++looks < 500 && reader.catchUp());
    }
    console.log(`note: jobs finished today in ${repo.label}: ${jobs.first} at the first picture, ${jobs.then} after ${looks} look(s) back`)
    check(jobs.then >= jobs.first && looks < 500, `the read back ends and takes no folder away: ${JSON.stringify({ ...jobs, looks })}`)
    await p.waitForTimeout(400)
    same('everyone has a phone', (await see(p)).without, 0)
    await shot(p, `real-${theme}-${repo.label.replace(/[^\w-]/g, '')}`)
    await p.close()
  }

  /** Three tabs open: one CEO, and it is still told which tab waits. */
  const tabs = async () => {
    const p = await open('light', 960)
    const open3 = [CEO, { id: 't2', title: 'Write the texts', status: 'waiting', waitingFor: 'permission prompt', startedAt: 2 }, { id: 't3', title: 'Old plan', status: 'idle', startedAt: 3 }]
    await send(p, office().look(0, { tabs: open3 }))
    await p.waitForTimeout(400)
    const seen = await p.evaluate(() => ({
      ceos: [...document.querySelectorAll('.fig[data-place=ceo]')].map(f => [f.querySelector('.name').textContent, f.dataset.state, f.title || f.getAttribute('aria-label')]),
      desks: document.querySelectorAll('.desk.boss').length,
      dot: getComputedStyle(document.querySelector('.fig[data-place=ceo] .lit')).backgroundColor === getComputedStyle(document.querySelector('.count.working i')).backgroundColor,
      top: document.querySelector('#counts').textContent,
    }))
    same('three tabs: one CEO', [seen.ceos.length, seen.ceos[0]?.slice(0, 2), seen.desks], [1, ['CEO', 'waiting'], 3]) // the other two such desks are HR's
    check(seen.dot, 'three tabs: one of them works, so the dot is green')
    check(/Waiting for you: Write the texts \(needs a permission\)/.test(seen.top), `three tabs: the top says ${seen.top}`)
    check(['Ship the release: working', 'Write the texts: waiting for a permission from you', 'Old plan: idle'].every(t => seen.ceos[0]?.[2]?.includes(t)), `three tabs: hovering says ${seen.ceos[0]?.[2]}`)
    await p.locator('#stage').screenshot({ path: `${T}/s-10-one-ceo.png` })
    await p.close()
  }

  /** A coffee: the cup goes up level, is tilted only at the lips, and nobody drinks in step with the next one. */
  const coffee = async theme => {
    const p = await open(theme, 960)
    const o = office()
    await send(p, o.look(0, WAIT(o, TEAM)))
    await p.waitForTimeout(400)
    const path = await p.evaluate(() => {
      const figs = [...document.querySelectorAll('.fig[data-place=cafe]')]
      const arms = f => ['.upper', '.fore', '.cup', '.steam'].flatMap(q => f.querySelector(q)?.getAnimations() ?? []).filter(x => x.animationName.startsWith('sip'))
      const f = figs[0]
      const out = { drinkers: figs.length, delays: figs.map(g => arms(g)[0]?.effect.getTiming().delay), steps: [] }
      if (!arms(f).length) return out
      const cup = f.querySelector('.cup')
      const base = f.querySelector('.person').getScreenCTM().inverse()
      const { duration, delay } = arms(f)[0].effect.getComputedTiming()
      for (const a of arms(f)) a.pause()
      for (let i = 0; i <= 100; i++) {
        for (const a of arms(f)) a.currentTime = delay + duration * (1 + i / 100)
        const m = base.multiply(cup.getScreenCTM())
        const rim = new DOMPoint(20.4, 41).matrixTransform(m) // the edge of the cup on the side of the face
        out.steps.push({ tilt: (Math.atan2(m.b, m.a) * 180) / Math.PI, away: Math.hypot(rim.x - 24, rim.y - 19.8), steam: Number(getComputedStyle(f.querySelector('.steam')).strokeOpacity) })
      }
      return out
    })
    check(path.steps.length > 0, 'coffee: no arm that drinks')
    if (path.steps.length) {
      check(path.steps.some(s => s.away < 1 && s.tilt > 20), 'coffee: it never reaches the mouth')
      const spilt = path.steps.filter(s => s.tilt > 6 && s.away > 1.5)
      check(!spilt.length, `coffee: poured out in ${spilt.length} of 101 moments, ${JSON.stringify(spilt[0])}`)
      const foggy = path.steps.filter(s => s.away < 6 && s.steam > 0.05)
      check(!foggy.length, `coffee: steam over the face in ${foggy.length} of 101 moments, ${JSON.stringify(foggy[0])}`)
      check(path.steps[0].steam > 0.5, 'coffee: a cup that is held does not steam')
      check(new Set(path.delays).size === path.drinkers, `coffee: in step: ${path.delays}`)
    }
    await p.evaluate(() => {
      const f = document.querySelector('.fig[data-place=cafe]')
      for (const q of ['.upper', '.fore', '.cup', '.steam']) for (const a of f.querySelector(q)?.getAnimations() ?? []) if (a.animationName.startsWith('sip')) a.currentTime = a.effect.getComputedTiming().delay + a.effect.getComputedTiming().duration * 1.76
    })
    await p.locator('#stage').screenshot({ path: `${T}/s-9-coffee-${theme}.png`, clip: undefined })
    await p.close()
  }

  /**
   * The size of this tab: by its buttons and by Ctrl and the wheel, kept by the panel, with the floor laid out again for the room that is left.
   * `old`: in a browser with the old rules for zoom, as Antigravity (Chrome 142) has them: what lies in the sheet is told in its own pixels there.
   */
  const zoom = async (theme, width, old) => {
    const own = old && (await chromium.launch({ args: ['--disable-blink-features=StandardizedBrowserZoom'] }))
    const p = await open(theme, width, false, undefined, own || browser)
    const o = office()
    o.manager = { ...o.manager, say: 'word', word: { text: 'All calm.', at: Date.now() - 60e3 } }
    const runs = [o.run('r1', 'code-fixer', 'Fix the sign-out leftovers', { tool: 'Edit' }), o.run('r2', 'data-analyst', 'Count', { messages: [{ at: NOW, to: 'flutter-architect' }] }), o.run('r3', 'flutter-architect', 'Draw')]
    const { past } = WAIT(o, ['qa-tester', 'researcher'], false)
    const size = () => p.evaluate(() => {
      const [stage, sheet, row, wrap, main, top] = ['#stage', '#sheet', '.zoom', '.floorwrap', 'main', '.top'].map(q => document.querySelector(q))
      const range = document.createRange()
      const said = document.querySelector('.say .words').firstChild
      const broken = [...said.data.matchAll(/\S+/g)].filter(w => (range.setStart(said, w.index), range.setEnd(said, w.index + w[0].length), range.getClientRects().length > 1)).map(w => w[0])
      // How large the sheet is on the screen is measured at the box around it, which has the screen's pixels under the old rules and the new ones.
      const high = main.getBoundingClientRect().bottom - top.getBoundingClientRect().bottom - parseFloat(getComputedStyle(top).marginBottom)
      return { level: document.querySelector('#size').textContent, scale: +(high / sheet.offsetHeight).toFixed(2), floor: stage.offsetWidth, room: wrap.clientWidth, main: main.clientWidth, buttons: Math.round(row.getBoundingClientRect().height), broken,
        off: [...document.querySelectorAll('.zoom button:disabled')].map(b => b.id), pageWide: document.documentElement.scrollWidth > innerWidth, floorScrolls: wrap.scrollWidth > wrap.clientWidth, window: [innerWidth, devicePixelRatio], floors: document.querySelectorAll('.floor').length }
    })
    const told = () => p.evaluate(() => sent.splice(0).filter(m => m.type === 'zoom').map(m => m.level))
    await send(p, o.look(0, { runs, past }))
    await p.waitForTimeout(300)
    const usual = await size()
    same(`zoom ${width}: as it was`, [usual.level, usual.scale, usual.off], ['100%', 1, []])
    for (const level of [50, 80, 125, 150, 200]) {
      await p.evaluate(l => window.postMessage({ type: 'zoom', level: l }, '*'), level) // as the panel tells it
      await p.waitForTimeout(250)
      const s = await size()
      const room = Math.min(1240, s.main / (level / 100))
      const fits = Math.max(560, Math.floor(room))
      check(s.level === `${level}%` && s.scale === level / 100 && Math.abs(s.room - room) <= 1 && Math.abs(s.floor - fits) <= 1, `zoom ${width} to ${level}%: ${JSON.stringify(s)}, a floor of ${fits} fits`)
      same(`zoom ${width} to ${level}%: words broken in the bubble`, s.broken, [])
      same(`zoom ${width} to ${level}%: the buttons keep their size, the window its own, and one floor is there`, [s.buttons, s.window, s.floors, s.off], [usual.buttons, usual.window, 1, level === 50 ? ['smaller'] : level === 200 ? ['larger'] : []])
      check(!s.pageWide && s.floorScrolls === room < 559, `zoom ${width} to ${level}%: what does not fit is scrolled in the floor's own frame: ${JSON.stringify(s)}`)
      await covered(p, `zoom ${theme} ${width} ${level}%`)
      // Everyone stands at their own desk, whatever the size: feet and desk are measured on the screen.
      const off = await p.evaluate(() => [...document.querySelectorAll('.fig[data-place=desk]')].map(f => {
        const d = [...document.querySelectorAll('.desk')].find(x => x.querySelector('.label').textContent === f.querySelector('.name').textContent).getBoundingClientRect()
        const r = f.querySelector('.who').getBoundingClientRect()
        return Math.abs(r.x + r.width / 2 - d.x - d.width / 2)
      }))
      check(off.length >= 4 && off.every(x => x < 3), `zoom ${width} to ${level}%: not at their desks: ${off.map(Math.round)}`)
      if (level !== 125) await shot(p, `20-zoom-${level}-${theme}-${width}${old ? '-old' : ''}`)
    }
    same(`zoom ${width}: what the panel tells is not told back`, await told(), [])
    await p.click('#smaller')
    await p.click('#size')
    await p.click('#larger')
    same(`zoom ${width}: the buttons`, [await told(), (await size()).level], [[175, 100, 110], '110%'])
    await p.click('#size')
    // Ctrl and the wheel, over the floor; the wheel alone goes on scrolling.
    const stage = await p.locator('#stage').boundingBox()
    await p.mouse.move(stage.x + 300, stage.y + 300)
    await told()
    await p.keyboard.down('Control')
    for (const by of [-100, -100, 100]) await p.mouse.wheel(0, by)
    await p.waitForTimeout(200)
    await p.keyboard.up('Control')
    const turnedTo = await size()
    same(`zoom ${width}: Ctrl and the wheel`, [await told(), turnedTo.level, turnedTo.window], [[110, 125, 110], '110%', usual.window])
    await p.setViewportSize({ width, height: 500 })
    await p.evaluate(() => scrollTo(0, 0))
    await p.mouse.wheel(0, 200)
    await p.waitForTimeout(300)
    same(`zoom ${width}: the wheel alone scrolls`, [await told(), (await size()).level, await p.evaluate(() => scrollY > 100)], [[], '110%', true])
    // What lies under the mouse stays near it.
    const under = () => p.evaluate(y => { const [m, t] = ['main', '.top'].map(q => document.querySelector(q).getBoundingClientRect().bottom); return (y - t) / (m - t) }, 250)
    await p.mouse.move(stage.x + 300, 250)
    const before = await under()
    await p.keyboard.down('Control')
    await p.mouse.wheel(0, -100)
    await p.waitForTimeout(200)
    await p.keyboard.up('Control')
    check(Math.abs((await under()) - before) < 0.01, `zoom ${width}: the place under the mouse went from ${before.toFixed(3)} to ${(await under()).toFixed(3)} of the page`)
    await p.setViewportSize({ width, height: 900 })
    // Someone comes in while it is larger and is called into a meeting half way: no jump, and it ends where it should.
    await p.evaluate(() => {
      window.path = []
      const step = () => {
        const f = [...document.querySelectorAll('.fig')].find(x => x.querySelector('.name').textContent === 'handoff-writer')
        const s = document.querySelector('#stage').getBoundingClientRect()
        const r = f?.getBoundingClientRect()
        if (r) path.push([document.timeline.currentTime, r.x - s.x, r.y - s.y]) // the picture's own time: a busy page draws late
        window.filming = requestAnimationFrame(step)
      }
      step()
    })
    const late = o.run('r9', 'handoff-writer', 'Write it down', { startedAt: o.now - 60e3 })
    await send(p, o.look(1000, { runs: [...runs, late], past }))
    await p.waitForTimeout(700)
    const pair = ['r9', 'r10'].map((id, i) => o.run(id, ['handoff-writer', 'release-engineer'][i], 'Write it down', { startedAt: o.now }))
    await send(p, o.look(500, { runs: [...runs, ...pair], past }))
    await settled(p)
    const walked = await p.evaluate(() => {
      cancelAnimationFrame(filming)
      const f = [...document.querySelectorAll('.fig')].find(x => x.querySelector('.name').textContent === 'handoff-writer')
      const s = document.querySelector('#stage')
      const scale = +(s.getBoundingClientRect().width / s.offsetWidth).toFixed(2)
      // 230 px a second, and up to 400 on the longest ways, which take 4.5 s at most. What is more than that in one step is a jump.
      return { place: f.dataset.place, pictures: path.length, scale, jump: Math.round(Math.max(...path.slice(1).map(([t, x, y], i) => Math.hypot(x - path[i][1], y - path[i][2]) / scale - (400 * (t - path[i][0])) / 1000))) }
    })
    check(walked.place === 'meeting' && walked.pictures > 30 && walked.scale === (old ? 1 : 1.25) && walked.jump < 10, `zoom ${width}: the way in: ${JSON.stringify(walked)}`)
    await p.close()
    await own?.close()
  }

  const scenes = {
    calls: () => [calls('dark', 960), calls('light', 1240)],
    back: () => [lookBack('dark', 960), lookBack('light', 860)],
    coffee: () => [coffee('dark'), coffee('light'), tabs(), fetch('dark', 22), fetch('light')],
    manager: () => [manager('dark', 900), manager('light', 560), manager('light', 1240)],
    huddle: () => [huddle('dark', 960), huddle('light', 860, true)],
    work: () => [work('dark', 11), work('dark', 22), work('light', 11), work('light', 22), work('light', 18.25, true)],
    zoom: () => [zoom('dark', 1000), zoom('light', 700), zoom('light', 1700), zoom('dark', 800, true)],
    real: () => [real('light', 0, 1000), real('dark', 1, 900)],
  }
  const [first] = await Promise.all(Object.entries(scenes).flatMap(([name, play]) => (!only || only === name ? play() : [])))
  await Promise.race([browser.close(), new Promise(done => setTimeout(done, 5000))])
  if (first) console.log(JSON.stringify(first))
  console.log(wrong.length ? `WRONG\n- ${wrong.join('\n- ')}` : 'all as it should be')
  process.exit(wrong.length ? 1 : 0)
})().catch(err => {
  console.log(`FAILED ${err.message}\n- ${wrong.join('\n- ')}`)
  process.exit(1)
})
