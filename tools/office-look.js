// node tools/office-look.js <this folder> <empty folder>: plays the office with made-up agents in a real browser, takes
// pictures, and fails on what the unit tests cannot see: a page error, a name nobody can read, someone walking for a talk
// that is a phone call, two ends of a call with different numbers, joy for someone who is not being paid. SCALE=2: finer pictures.
// A third argument plays some scenes only: calls, back, coffee, huddle or real. Two at a time side by side finish sooner than all in one.
const fs = require('fs')
const path = require('path')
const [, , X, T, only] = process.argv
const { chromium } = require(process.env.USERPROFILE + '/.claude/tools/browser-upload/node_modules/playwright-core')
const { HUDDLE, MEET, buildOffice } = require(X + '/office/model.js')
const { OfficeReader } = require(X + '/office/sources.js')

const body = /<body[\s\S]*<\/main>/.exec(fs.readFileSync(X + '/office/panel.js', 'utf8'))[0]
const themes = {
  dark: { foreground: '#cccccc', descriptionForeground: '#9d9d9d', 'editor-background': '#1f1f1f', 'panel-border': '#2b2b2b', 'dropdown-background': '#313131', 'dropdown-foreground': '#cccccc', 'dropdown-border': '#3c3c3c', 'charts-green': '#89d185', 'charts-red': '#f14c4c', 'charts-yellow': '#cca700', 'charts-blue': '#3794ff' },
  light: { foreground: '#3b3b3b', descriptionForeground: '#6b6b6b', 'editor-background': '#ffffff', 'panel-border': '#e5e5e5', 'dropdown-background': '#ffffff', 'dropdown-foreground': '#3b3b3b', 'dropdown-border': '#cecece', 'charts-green': '#388a34', 'charts-red': '#e51400', 'charts-yellow': '#bf8803', 'charts-blue': '#1a85ff' },
}
for (const [t, colours] of Object.entries(themes)) {
  const vars = Object.entries({ ...colours, 'font-family': 'Segoe UI', 'font-size': '13px' }).map(([k, v]) => `--vscode-${k}:${v}`).join(';')
  fs.writeFileSync(`${T}/office-${t}.html`, `<!doctype html><html><head><style>:root{${vars}}</style><link rel=stylesheet href="file:///${X}/media/plan.css"><link rel=stylesheet href="file:///${X}/media/office.css"></head>${body}<script>window.sent=[];window.acquireVsCodeApi=()=>({postMessage:m=>sent.push(m)})</script><script src="file:///${X}/media/office.js"></script></body></html>`)
}

const roster = ['ceo', 'code-fixer', 'code-reviewer', 'dashboard-designer', 'data-analyst', 'flutter-architect', 'flutter-frontend-designer', 'handoff-writer', 'qa-tester', 'reconciliation-expert', 'release-engineer', 'researcher'].map(name => ({ name, about: `${name} does its part`, lead: name === 'ceo' }))
const CEO = { id: 't1', title: 'Ship the release', role: 'ceo', status: 'busy', startedAt: 1 }
const NOW = 1_800_000_000_000 // a fixed minute: who has a coffee depends on the clock
const wrong = []
const check = (ok, what) => ok || wrong.push(what)

/** An office of its own clock: `look` moves the clock and gives the model for these runs. */
function office(repo = 'shop-app') {
  const memory = {}
  const o = { now: NOW }
  o.run = (id, type, label, over) => ({ id, type, label, tab: 't1', state: 'working', startedAt: o.now - 600e3, wroteAt: o.now, tool: 'Bash', messages: [], ...over })
  o.look = (ms, { runs = [], past = [], tabs = [CEO] }) => {
    o.now += ms
    return buildOffice({ repo: { key: 'k', label: repo }, repos: [{ key: 'k', label: repo, tabs: tabs.length }], roster, tabs, runs, past, lastJobs: { researcher: { label: 'Compare stores', at: NOW - 3600e3 } }, now: o.now }, memory)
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
      const texts = owners.flatMap(o => ['.name', '.label', '.phone', '.tag'].map(q => ({ o, q, z: +o.style.zIndex, n: o.querySelector(q), r: words(o.querySelector(q)) })).filter(t => t.r))
      for (const t of texts) {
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
    await p.waitForSelector('.joy', { state: 'attached', timeout: 8000 })
    same('then the pay, once back at the desk', (await see(p)).joy, ['qa-tester'])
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

  /** The repositories with an open tab on this computer, whatever they are. */
  const real = async (theme, n, width) => {
    const reader = new OfficeReader()
    const repo = reader.snapshot().repos.filter(r => r.tabs)[n]
    if (!repo) return console.log(`no open tab for picture ${n + 1} of a real office`)
    const p = await open(theme, width)
    await send(p, buildOffice(reader.snapshot({ pick: repo.key }), {}))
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
    coffee: () => [coffee('dark'), coffee('light'), tabs()],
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
