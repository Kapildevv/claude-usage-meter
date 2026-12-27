// node --test format.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const f = require('./format.js')

const IST = { locale: 'en-GB', timeZone: 'Asia/Kolkata' }
const NOW = Date.parse('2026-10-14T04:30:00Z') // Wed 14 Oct, 10:00 IST

// The shape GET /api/oauth/usage answered on 2026-10-14, trimmed.
const PLAN = {
  five_hour: { utilization: 9.0, resets_at: '2026-10-14T07:30:00.453921+00:00' },
  seven_day: { utilization: 36.0, resets_at: '2026-10-17T14:00:00.453947+00:00' },
  limits: [
    { kind: 'session', percent: 9, resets_at: '2026-10-14T07:30:00.453921+00:00', scope: null },
    { kind: 'weekly_all', percent: 36, resets_at: '2026-10-17T14:00:00.453947+00:00', scope: null },
    { kind: 'weekly_scoped', percent: 0, resets_at: '2026-10-17T14:00:00+00:00', scope: { model: { id: null, display_name: 'Fable' }, surface: null } },
  ],
}

test('plan windows include the Fable week by its display name', () => {
  const w = f.planWindows(PLAN)
  assert.deepEqual(w.map(x => [x.label, x.percentUsed]), [['5h', 9], ['7d', 36], ['Fable', 0]])
})

test('a reply without limits falls back to five_hour / seven_day', () => {
  const { limits, ...old } = PLAN
  assert.deepEqual(f.planWindows(old).map(x => [x.label, x.percentUsed]), [['5h', 9], ['7d', 36]])
})

test('reset clock: time today, weekday this week, date beyond', () => {
  assert.equal(f.resetClock('2026-10-14T07:30:00Z', NOW, IST), '13:00')
  assert.equal(f.resetClock('2026-10-17T14:00:00Z', NOW, IST), 'Sat 19:30')
  assert.equal(f.resetClock('2026-10-21T14:00:00Z', NOW, IST), '21 Oct 19:30')
  assert.equal(f.resetClock(undefined, NOW, IST), '')
})

test('status text is the 5h and 7d figures alone while nothing is close', () => {
  const file = { at: NOW, context: { percent: 12 } }
  assert.equal(f.statusText(f.planWindows(PLAN), file, NOW), '5h 9% · 7d 36%')
})

test('a window near its limit adds its reset countdown', () => {
  const near = { ...PLAN, limits: PLAN.limits.map(l => (l.kind === 'session' ? { ...l, percent: 84 } : l)) }
  assert.equal(f.statusText(f.planWindows(near), undefined, NOW), '5h 84% ↻3h01m · 7d 36%')
})

test('a model week joins the status bar once it reaches half, or leads', () => {
  const at = p => ({ ...PLAN, limits: PLAN.limits.map(l => (l.kind === 'weekly_scoped' ? { ...l, percent: p } : l)) })
  assert.equal(f.statusText(f.planWindows(at(30)), undefined, NOW), '5h 9% · 7d 36%')
  // Below half but the highest window: it is the one about to bind.
  assert.equal(f.statusText(f.planWindows(at(49)), undefined, NOW), '5h 9% · 7d 36% · Fable 49%')
  assert.equal(f.statusText(f.planWindows(at(55)), undefined, NOW), '5h 9% · 7d 36% · Fable 55%')
  const low = { limits: [{ kind: 'session', percent: 2 }, { kind: 'weekly_all', percent: 3 }, { ...PLAN.limits[2], percent: 4 }] }
  assert.equal(f.statusText(f.planWindows(low), undefined, NOW), '5h 2% · 7d 3% · Fable 4%')
})

test('a passed reset reads 0%, not the old percentage', () => {
  const later = Date.parse('2026-10-14T08:00:00Z')
  assert.equal(f.statusText(f.planWindows(PLAN), undefined, later), '5h 0% · 7d 36%')
})

test('bars fill by tenths, show any use at all, and colour by level', () => {
  const cells = s => s.replace(/<[^>]+>/g, '')
  assert.equal(cells(f.bar(0)), '▱▱▱▱▱▱▱▱▱▱')
  assert.equal(cells(f.bar(2)), '▰▱▱▱▱▱▱▱▱▱')
  assert.equal(cells(f.bar(36)), '▰▰▰▰▱▱▱▱▱▱')
  assert.equal(cells(f.bar(100)), '▰▰▰▰▰▰▰▰▰▰')
  assert.match(f.bar(36), /charts-blue/)
  assert.match(f.bar(75), /charts-yellow/)
  assert.match(f.bar(95), /charts-red/)
  // VS Code's hover sanitizer keeps a span's style only in this exact shape.
  for (const style of f.bar(50).match(/style="[^"]*"/g)) assert.match(style, /^style="color:var\(--vscode(-[a-zA-Z0-9]+)+\);"$/)
})

test('a stale plan reading keeps Fable beside the fresher header figures', () => {
  const plan = { at: NOW - 30 * f.MINUTE, windows: f.planWindows(PLAN) }
  const file = { at: NOW, rateLimits: [{ kind: 'five_hour', percentUsed: 20, resetsAt: PLAN.five_hour.resets_at }, { kind: 'seven_day', percentUsed: 38, resetsAt: PLAN.seven_day.resets_at }] }
  assert.deepEqual(f.pickWindows(file, plan).map(x => [x.label, x.percentUsed]), [['5h', 20], ['7d', 38], ['Fable', 0]])
  assert.deepEqual(f.pickWindows(file, { ...plan, at: NOW }).map(x => x.percentUsed), [9, 36, 0])
  assert.deepEqual(f.pickWindows(file, undefined).map(x => x.label), ['5h', '7d'])
})

test('tooltip is a table: name, bar, percent, reset time and countdown', () => {
  const lines = f.tooltipLines(f.planWindows(PLAN), undefined, { at: NOW }, NOW, IST)
  const row = name => lines.find(l => l.startsWith(`| ${name} |`))
  assert.match(row('5-hour'), /\| 9% \| 13:00 · in 3h01m \|$/)
  assert.match(row('Weekly'), /\| 36% \| Sat 19:30 · in 3d9h \|$/)
  assert.match(row('Fable week'), /\| 0% \| Sat 19:30 · in 3d9h \|$/)
})

test('tooltip adds context and cost on one line, and says how fresh it is', () => {
  const file = { at: NOW - 2 * f.MINUTE, context: { tokens: 100_510, window: 1_000_000, percent: 10 }, cost: { usd: 0.708 } }
  const text = f.tooltipLines(f.planWindows(PLAN), file, { at: NOW }, NOW, IST).join('\n')
  assert.match(text, /Context \*\*10%\*\* of 1M/)
  assert.match(text, /\*\*\$0\.71\*\* session/)
  assert.match(text, /Updated limits just now · context 2 min ago/)
})

test('the Office tab\'s wall board: the 5-hour and the weekly limit as the status bar reads them, never a model\'s own week', () => {
  const windows = f.planWindows(PLAN)
  assert.deepEqual(f.wallBoard({ windows, planAt: NOW - 60_000, fileAt: NOW - 5 * 60_000 }), {
    five: { percent: 9, resetsAt: PLAN.limits[0].resets_at },
    week: { percent: 36, resetsAt: PLAN.limits[1].resets_at },
    at: NOW - 60_000,
  })
  // The mod's own file names the two otherwise, and knows no model week.
  const file = { at: NOW, rateLimits: [{ kind: 'seven_day', percentUsed: 38, resetsAt: PLAN.seven_day.resets_at }, { kind: 'five_hour', percentUsed: 20, resetsAt: PLAN.five_hour.resets_at }] }
  const own = f.wallBoard({ windows: f.pickWindows(file, undefined), fileAt: NOW })
  assert.deepEqual([own.five.percent, own.week.percent, own.at], [20, 38, NOW])
  // One of the two is missing: the other is still shown. Only a model's week, or nothing at all: no reading.
  assert.deepEqual(f.wallBoard({ windows: windows.slice(1), planAt: NOW }), { five: undefined, week: { percent: 36, resetsAt: PLAN.limits[1].resets_at }, at: NOW })
  assert.equal(f.wallBoard({ windows: windows.slice(2), planAt: NOW }), undefined)
  assert.equal(f.wallBoard({ windows: [], fileAt: NOW }), undefined)
  assert.equal(f.wallBoard(undefined), undefined)
})
