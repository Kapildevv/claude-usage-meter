// node tools/office-look.js <this folder> <empty folder>: plays the office with made-up agents in a real browser, takes
// pictures, and fails on what the unit tests cannot see: a page error, a name nobody can read, someone walking for a talk
// that is a phone call, two ends of a call with different numbers, joy for someone who is not being paid, a cup that comes from
// nowhere. SCALE=2: finer pictures. A third argument plays one scene only: calls, back, coffee, huddle, manager or real. Three at a time side by side,
// each with an empty folder of its own; all six at once are too much for `calls`, which measures two seconds.
const fs = require('fs')
const path = require('path')
const [, , X, T, only] = process.argv
const { chromium } = require(process.env.USERPROFILE + '/.claude/tools/browser-upload/node_modules/playwright-core')
const { HUDDLE, MEET, buildOffice } = require(X + '/office/model.js')
const { OfficeReader } = require(X + '/office/sources.js')
const { Manager } = require(X + '/office/manager.js')

const body = /<body[\s\S]*<\/main>/.exec(fs.readFileSync(X + '/office/panel.js', 'utf8'))[0]
const themes = {
  dark: { foreground: '#cccccc', descriptionForeground: '#9d9d9d', 'editor-background': '#1f1f1f', 'panel-border': '#2b2b2b', 'dropdown-background': '#313131', 'dropdown-foreground': '#cccccc', 'dropdown-border': '#3c3c3c', 'charts-green': '#89d185', 'charts-red': '#f14c4c', 'charts-yellow': '#cca700', 'charts-blue': '#3794ff' },
  light: { foreground: '#3b3b3b', descriptionForeground: '#6b6b6b', 'editor-background': '#ffffff', 'panel-border': '#e5e5e5', 'dropdown-background': '#ffffff', 'dropdown-foreground': '#3b3b3b', 'dropdown-border': '#cecece', 'charts-green': '#388a34', 'charts-red': '#e51400', 'charts-yellow': '#bf8803', 'charts-blue': '#1a85ff' },
}
for (const [t, colours] of Object.entries(themes)) {
  const vars = Object.entries({ ...colours, 'font-family': 'Segoe UI', 'font-size': '13px' }).map(([k, v]) => `--vscode-${k}:${v}`).join(';')
  fs.writeFileSync(`${T}/office-${t}.html`, `<!doctype html><html><head><meta charset=utf-8><style>:root{${vars}}</style><link rel=stylesheet href="file:///${X}/media/plan.css"><link rel=stylesheet href="file:///${X}/media/office.css"></head>${body}<script>window.sent=[];window.acquireVsCodeApi=()=>({postMessage:m=>sent.push(m)})</script><script src="file:///${X}/media/office.js"></script></body></html>`)
}

const roster = ['ceo', 'code-fixer', 'code-reviewer', 'dashboard-designer', 'data-analyst', 'flutter-architect', 'flutter-frontend-designer', 'handoff-writer', 'qa-tester', 'reconciliation-expert', 'release-engineer', 'researcher'].map(name => ({ name, about: `${name} does its part`, lead: name === 'ceo' }))
const CEO = { id: 't1', title: 'Ship the release', role: 'ceo', status: 'busy', startedAt: 1 }
const NOW = 1_800_000_000_000 // a fixed minute: who has a coffee depends on the clock
const wrong = []
const check = (ok, what) => ok || wrong.push(what)

/** An office of its own clock: `look` moves the clock and gives the model for these runs. */
function office(repo = 'shop-app') {
  const memory = {}
  const o = { now: NOW, manager: { facts: [], say: 'calm', calling: false, calls: 3, tokens: 5400, limit: 60 } }
  o.run = (id, type, label, over) => ({ id, type, label, tab: 't1', state: 'working', startedAt: o.now - 600e3, wroteAt: o.now, tool: 'Bash', messages: [], ...over })
  o.look = (ms, { runs = [], past = [], tabs = [CEO] }) => {
    o.now += ms
    return buildOffice({ repo: { key: 'k', label: repo }, repos: [{ key: 'k', label: repo, tabs: tabs.length }], roster, tabs, runs, past, lastJobs: { researcher: { label: 'Compare stores', at: NOW - 3600e3 } }, manager: o.manager, now: o.now }, memory)
  }
  return o
}

;(async () => {
  const browser = await chromium.launch({ args: process.env.GPU === '1' ? ['--use-angle=d3d11', '--force_high_performance_gpu', '--ignore-gpu-blocklist'] : [] })
  const open = async (theme, width, still) => {
    const p = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: +process.env.SCALE || 1 })
    if (still) await p.emulateMedia({ reducedMotion: 'reduce' })
    p.on('pageerror', e => wrong.push(`page error: ${e.message}`))
    p.on('console', m => m.type() === 'error' && wrong.push(`page error: ${m.text()}`))
    await p.goto(`file:///${T}/office-${theme}.html`)
    return p
  }
  const send = (p, model) => p.evaluate(m => window.postMessage({ type: 'office', model: m }, '*'), model)
  const shot = (p, name) => p.screenshot({ path: `${T}/s-${name}.png`, fullPage: true })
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
      const owners = [...document.querySelectorAll('.fig'), ...document.querySelectorAll('.desk')]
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
    await shot(p, `1-start-${theme}`)
    const qa = o.run('r2', 'qa-tester', 'Check the sign-out', { startedAt: o.now + 100 })
    await send(p, o.look(1000, { runs: [fixer, qa] }))
    await p.waitForTimeout(500)
    let s = await see(p)
    same('a job by phone: nobody walks', s.walking, [])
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
    same('HR calls: only the one being paid is happy', [s.joy, s.phones['qa-tester'], s.phones.HR, s.lines], [['qa-tester'], '1', '1', 1])
    same('nobody walks for the pay', s.walking, [])
    await shot(p, `4-salary-by-phone-${theme}`)
    await p.waitForTimeout(2200)
    const joys = await p.evaluate(() => Object.fromEntries(Object.entries(joys).filter(([, j]) => j.from).map(([k, j]) => [k, j.ms])))
    check(Object.keys(joys).length === 1 && Math.abs(joys['qa-tester'] - 2000) < 150, `two seconds of joy: ${JSON.stringify(joys)}`)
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
    await covered(p, `look back ${theme} ${width}`)
    await shot(p, `5-look-back-${theme}`)
    await send(p, o.look(HUDDLE, { past, runs: [last] }))
    // Who is happy is read in the same look that finds them: asked a moment later, the two seconds can be over.
    const happy = await p.waitForFunction(() => { const n = [...document.querySelectorAll('.joy .name')].map(e => e.textContent); return n.length && n }, undefined, { timeout: 8000 })
    same('then the pay, once back at the desk', await happy.jsonValue(), ['qa-tester'])
    await settled(p)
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
  const fetch = async theme => {
    const p = await open(theme, 960)
    const o = office()
    await send(p, o.look(0, {}))
    await p.waitForTimeout(300)
    await p.evaluate(() => {
      window.trail = {}
      const step = () => {
        const floor = document.querySelector('#stage').getBoundingClientRect()
        for (const f of document.querySelectorAll('.fig')) {
          const shown = q => getComputedStyle(f.querySelector(q)).display !== 'none'
          const at = f.querySelector('.person').getBoundingClientRect()
          const now = { t: performance.now(), x: at.x + 24 - floor.x, y: at.bottom - floor.y, walks: f.classList.contains('walking'), back: shown('.nape'), cup: shown('.drink'), brews: f.classList.contains('brewing'), pours: getComputedStyle(document.querySelector('.pour')).display !== 'none', place: f.dataset.place }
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
    await send(p, o.look(3 * 60e3, {})) // three minutes later all the drinkers are others: a queue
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
    let up = 0
    const late = {} // how long someone has looked the wrong way, in ms: a turn may come a few frames after the corner
    for (const [name, t] of Object.entries(trail)) for (let i = 1; i < t.length; i++) {
      const [a, b] = [t[i - 1], t[i]]
      if (!a.walks || !b.walks) continue
      // Not at a corner: the class turns a frame or so beside it.
      const steady = t.slice(Math.max(0, i - 4), i + 4).every(s => s.walks) && t[i + 3] && Math.sign(t[i + 3].y - b.y) === Math.sign(b.y - a.y) && Math.sign(t[i - 4]?.y - t[i - 3]?.y) === Math.sign(a.y - b.y)
      if (!steady || Math.abs(b.y - a.y) < Math.abs(b.x - a.x) * 0.6) continue
      if (b.y < a.y - 0.5) up++
      const wrong = (b.y < a.y - 0.5 && !b.back) || (b.y > a.y + 0.5 && b.back)
      late[name] = wrong ? (late[name] ?? 0) + b.t - a.t : 0
      if (late[name] > 60) { check(false, `${name} walks ${b.y < a.y ? 'up with the face' : 'down with the back'} to us at ${Math.round(b.x)},${Math.round(b.y)}`); break }
      check(Math.hypot(b.x - a.x, b.y - a.y) < 20 + 0.6 * (b.t - a.t), `${name} jumps at ${Math.round(b.x)},${Math.round(b.y)}`)
    }
    check(up > 20, `coffee: only ${up} pictures of someone walking up`)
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
        return { text: words.textContent, when: say.querySelector('.when').textContent, lit: fig.dataset.lit, inside: b.left >= s.left && b.right <= s.right && b.top >= s.top && w.bottom <= b.bottom, whole: words.scrollHeight <= words.clientHeight + 1, seen: say.contains(top), below: document.querySelector('#manager').textContent, counts: document.querySelector('#counts').textContent }
      })
      check(got.inside && got.seen, `manager ${name} ${width}: the bubble is cut or covered`)
      check(/4 working/.test(got.counts), `manager: counted as an agent: ${got.counts}`)
      await p.screenshot({ path: `${T}/s-14-manager-${name}-${theme}-${width}.png`, fullPage: true })
      return got
    }
    let g = await play({}, 'calm')
    same('manager calm', [g.text, g.when, g.lit, g.whole], ['Nobody waits for you, and no agent is silent or failed.', 'now', 'off', true])
    const facts = [{ kind: 'waits', repo: 'shop-app', who: 'Ship the release', needs: 'a permission' }, { kind: 'silent', repo: 'site', who: 'fixer', task: 'Mend the menu', since: Date.now() - 12 * 60e3 }, { kind: 'lost', repo: 'site', who: 'writer', task: 'Texts', since: Date.now() }]
    g = await play({ facts, say: 'facts', calling: true }, 'facts')
    check(g.lit === 'on' && /And 1 more\.$/.test(g.text) && /site: writer did not finish “Texts”/.test(g.below), `manager facts: ${JSON.stringify(g)}`)
    const long = `${'In shop-app two agents may be on the same job, the check of the sign-out. '.repeat(5)}`.slice(0, 299) + '…'
    g = await play({ say: 'word', word: { text: long, at: Date.now() - 4 * 60e3 } }, 'long')
    check(g.when === '4 min ago' && g.below.includes(long) && /3 of 60 questions/.test(g.below), `manager long: ${JSON.stringify(g)}`)
    o.manager = undefined
    await send(p, o.look(0, { runs }))
    await settled(p)
    same('manager switched off', await p.evaluate(() => [document.querySelectorAll('.say, .fig[data-kind=manager]').length, document.querySelector('#manager').hidden]), [0, true])
    await p.close()
  }

  /** The repositories with an open tab on this computer, whatever they are. */
  const real = async (theme, n, width) => {
    const reader = new OfficeReader()
    const repo = reader.snapshot().repos.filter(r => r.tabs)[n]
    if (!repo) return console.log(`no open tab for picture ${n + 1} of a real office`)
    const p = await open(theme, width)
    await send(p, buildOffice({ ...reader.snapshot({ pick: repo.key }), manager: new Manager({ dir: `${T}/no-calls` }).look(reader.everyone(), { limit: 0 }) }, {}))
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
    same('three tabs: one CEO', [seen.ceos.length, seen.ceos[0]?.slice(0, 2), seen.desks], [1, ['CEO', 'waiting'], 2]) // the second such desk is HR's
    check(seen.dot, 'three tabs: one of them works, so the dot is green')
    check(/Waiting for you: Write the texts \(needs a permission\)/.test(seen.top), `three tabs: the top says ${seen.top}`)
    check(['Ship the release: working', 'Write the texts: waiting for a permission from you', 'Old plan: idle'].every(t => seen.ceos[0]?.[2]?.includes(t)), `three tabs: hovering says ${seen.ceos[0]?.[2]}`)
    await p.locator('#stage').screenshot({ path: `${T}/s-10-one-ceo.png` })
    await p.close()
  }

  /** A coffee: the cup goes up level, is tilted only at the lips, and nobody drinks in step with the next one. */
  const coffee = async theme => {
    const p = await open(theme, 960)
    await send(p, office().look(0, {}))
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

  const scenes = {
    calls: () => [calls('dark', 960), calls('light', 1240)],
    back: () => [lookBack('dark', 960), lookBack('light', 860)],
    coffee: () => [coffee('dark'), coffee('light'), tabs(), fetch('dark'), fetch('light')],
    manager: () => [manager('dark', 900), manager('light', 560), manager('light', 1240)],
    huddle: () => [huddle('dark', 960), huddle('light', 860, true)],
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
