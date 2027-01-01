// The page's arithmetic: where rooms, desks and figures go, and the way someone walks.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { ZOOMS, act, asked, awayWords, board, daylight, doing, doneWords, facing, factWords, finished, fitting, floorKey, inLine, inTheDark, layout, legAt, line, move, pile, route, saying, shelf, skillWords, span, spotOf, turned, waitWords, walksIn, wire, zoomed } = require('../media/office.js')

const status = require('../format.js')

const figure = (key, place, seat, desk) => ({ key, place, seat, desk })
const model = (over = {}) => ({ desks: 8, plates: Array(8).fill(''), seats: { ceo: 1, cafe: 4, meeting: 0 }, figures: [], ...over })
const inside = (p, r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h
const HEAD_ROOM = 32 + 60 // the back wall, and the heads of those behind the table
/** A standing figure with its name. */
const standing = s => ({ l: s.x - 28, r: s.x + 28, t: s.y - 62, b: s.y + 18 })
/** The manager's counter, with the name on its front. */
const counter = s => ({ l: s.x - 44, r: s.x + 44, t: s.y - 22, b: s.y + 22 })
const BIG = model({ desks: 24, seats: { ceo: 5, cafe: 24, meeting: 7 } })

for (const width of [300, 560, 760, 900, 1240, 2400]) {
  test(`the floor at ${width} px: everyone inside their room, no two in one spot`, () => {
    for (const m of [model(), BIG]) {
      const plan = layout(m, width)
      assert.ok(plan.width >= 560 && plan.width <= 1240)
      const { ceo, cafe, meeting, work } = plan.rooms
      assert.ok(ceo.x < cafe.x && cafe.x < meeting.x) // the order of the sketch
      assert.ok(work.y >= ceo.y + ceo.h)
      for (const place of ['ceo', 'cafe', 'meeting']) {
        const spots = Array.from({ length: Math.max(1, m.seats[place]) }, (_, i) => spotOf(plan, figure('x', place, i)))
        for (const p of spots) assert.ok(inside(p, plan.rooms[place]), `${place} ${JSON.stringify(p)}`)
        for (const a of spots) for (const b of spots) if (a !== b) assert.ok(Math.abs(a.x - b.x) >= 44 || Math.abs(a.y - b.y) >= 60, `${place}: ${JSON.stringify([a, b])}`)
      }
      assert.equal(plan.desks.length, m.desks)
      for (const a of plan.desks) {
        assert.ok(inside(a, work))
        for (const b of plan.desks) if (a !== b) assert.ok(Math.abs(a.x - b.x) >= 100 || Math.abs(a.y - b.y) >= 100)
      }
      assert.ok(plan.gate.x < plan.width / 4 && plan.gate.y > plan.desks[plan.desks.length - 1].y) // bottom left
    }
  })
}

test('eight desks stand in two rows, and HR\'s room fills up the second', () => {
  for (const width of [900, 1240]) {
    const rows = Map.groupBy(layout(model(), width).desks, d => d.y)
    assert.deepEqual([...rows.values()].map(r => r.length), [5, 3], String(width))
  }
  // The sheet the owner chose from had eleven: seven and four.
  assert.deepEqual([...Map.groupBy(layout(model({ desks: 11 }), 1240).desks, d => d.y).values()].map(r => r.length), [7, 4])
})

test('walking: from spot to spot, through the doors, never across a desk', () => {
  const plan = layout(BIG, 900)
  const spots = [
    ['ceo', spotOf(plan, figure('a', 'ceo', 4))],
    ['cafe', spotOf(plan, figure('b', 'cafe', 13))],
    ['meeting', spotOf(plan, figure('c', 'meeting', 2))],
    ['desk', spotOf(plan, figure('d', 'desk', 0, 0))],
    ['desk', spotOf(plan, figure('e', 'desk', 0, 17))],
    ['meeting', spotOf(plan, figure('g', 'meeting', 20))],
    ['gate', plan.gate],
  ]
  // A desk's body is below the feet of whoever sits at it, so the way along a row at foot height is clear.
  const hits = (p, q) =>
    [...plan.desks, ...plan.spots.payroll].some(d => {
      const box = { l: d.x - 36, r: d.x + 36, t: d.y + 4, b: d.y + 32 }
      return Math.max(p.x, q.x) > box.l && Math.min(p.x, q.x) < box.r && Math.max(p.y, q.y) > box.t && Math.min(p.y, q.y) < box.b
    })
  for (const [from, a] of spots) {
    for (const [to, b] of spots) {
      const way = route(plan, a, b)
      assert.deepEqual([way[0].x, way[0].y, way[way.length - 1].x, way[way.length - 1].y], [a.x, a.y, b.x, b.y])
      for (let i = 1; i < way.length; i++) assert.ok(!hits(way[i - 1], way[i]), `${from} to ${to}: ${JSON.stringify([way[i - 1], way[i]])}`)
      if (a === b) continue
      for (const [place, other] of [[from, to], [to, from]]) {
        const door = plan.rooms[place]?.door
        if (door && place !== other) assert.ok(way.some(p => p.x === door.x && Math.abs(p.y - door.y) < 1), `${from} to ${to} misses the door of ${place}`)
      }
    }
  }
})

test('what an agent is doing, in plain words', () => {
  assert.equal(doing({ tool: 'Bash' }), 'Running a command')
  assert.equal(doing({ tool: 'PowerShell' }), 'Running a command')
  assert.equal(doing({ tool: 'Edit' }), 'Editing a file')
  assert.equal(doing({ tool: 'mcp__claude-in-chrome__navigate' }), 'Using claude-in-chrome')
  assert.equal(doing({ tool: 'SomethingNew' }), 'Using SomethingNew')
  assert.equal(doing({ reporting: true }), 'Handing back its report')
  assert.equal(doing({}), 'Thinking')
})

test('the desk shows the kind of work, and only for someone at work at their desk', () => {
  const at = (tool, over) => act({ place: 'desk', state: 'working', tool, ...over })
  for (const tool of ['Edit', 'Write', 'NotebookEdit']) assert.equal(at(tool), 'edit', tool)
  for (const tool of ['Bash', 'PowerShell', 'Monitor', 'BashOutput']) assert.equal(at(tool), 'run', tool)
  for (const tool of ['Read', 'Skill', 'WebFetch']) assert.equal(at(tool), 'read', tool)
  for (const tool of ['Grep', 'Glob', 'LS', 'ToolSearch', 'WebSearch']) assert.equal(at(tool), 'find', tool)
  assert.equal(at(undefined), 'think') // given a job, no tool used yet
  // Anything else is work at the computer, and no more is claimed.
  for (const tool of ['mcp__claude-in-chrome__navigate', 'SomethingNew', 'Agent', 'SendMessage', 'constructor']) assert.equal(at(tool), 'use', tool)
  assert.equal(at('Edit', { state: 'idle' }), undefined)
  // In HR's room: salaries holds up the money, skills reads one.
  const hr = (key, state) => act({ key, kind: 'hr', place: 'payroll', state })
  assert.deepEqual(['hr', 'hr-skills'].map(k => hr(k, 'working')), ['pay', 'read'])
  assert.deepEqual(['hr', 'hr-skills'].map(k => hr(k, 'idle')), [undefined, undefined])
  assert.equal(at('Edit', { place: 'meeting' }), undefined)
  assert.equal(at(undefined, { reporting: true }), undefined) // on the phone with the CEO
})

test('day and night: light at noon, dark at midnight, and no jump in between', () => {
  assert.equal(daylight(12).dark, 0)
  for (const h of [0, 3, 22, 23.99]) assert.equal(daylight(h).dark, 1, `${h}`)
  for (const h of [6.5, 18.25]) assert.ok(daylight(h).dark > 0.2 && daylight(h).dark < 0.8, `${h}`)
  const channels = c => /^rgb\((\d+), (\d+), (\d+)\)$/.exec(c).slice(1).map(Number)
  for (let m = 0; m < 1440; m++) {
    const [a, b] = [daylight(m / 60), daylight(((m + 1) % 1440) / 60)]
    assert.ok(Math.abs(a.dark - b.dark) < 0.02, `dark at minute ${m}`)
    for (const k of ['high', 'low']) channels(a[k]).forEach((v, i) => assert.ok(v <= 255 && Math.abs(v - channels(b[k])[i]) <= 4, `${k} at minute ${m}`))
  }
  // The evening sky is warm at the bottom, the one at noon blue.
  const [red, , blue] = channels(daylight(18.25).low)
  assert.ok(red > blue)
  assert.ok(channels(daylight(12).high)[2] > channels(daylight(12).high)[0])
})

test('the size of the tab: one step at a time from wherever it stands, and never past the ends', () => {
  const up = [50]
  while (zoomed(up.at(-1), 1) !== up.at(-1)) up.push(zoomed(up.at(-1), 1))
  assert.deepEqual(up, ZOOMS)
  const down = [200]
  while (zoomed(down.at(-1), -1) !== down.at(-1)) down.push(zoomed(down.at(-1), -1))
  assert.deepEqual(down, [...ZOOMS].reverse())
  assert.ok(ZOOMS.includes(100))
  assert.deepEqual([zoomed(103, 1), zoomed(103, -1)], [110, 100]) // a level kept by another version
})

test('the wheel: one notch is one step, a pinch on a touchpad adds up to one, and turning back starts anew', () => {
  const steps = (...deltas) => {
    let rest = 0
    return deltas.map(d => {
      const [by, left] = turned(rest, d)
      rest = left
      return by
    })
  }
  assert.deepEqual(steps(-100, -100, 100), [1, 1, -1]) // away from you: larger
  assert.deepEqual(steps(-10, -10, -10, -10, -10, -10), [0, 0, 0, 0, 1, 0])
  assert.deepEqual(steps(-40, 20, 20, 20), [0, 0, 0, -1])
  assert.deepEqual(steps(0, 0), [0, 0]) // sideways only
})

test('who walks in by the gate: whoever comes for a job or a meeting, not who was there before this tab looked', () => {
  assert.equal(walksIn({ kind: 'staff', place: 'desk', state: 'working' }, false), true)
  assert.equal(walksIn({ kind: 'helper', place: 'meeting', state: 'idle' }, false), true)
  assert.equal(walksIn({ kind: 'staff', place: 'desk', state: 'working' }, true), false) // the first picture
  // The records of a long set are read a piece at a time: someone who waits has been there all along.
  assert.equal(walksIn({ kind: 'staff', place: 'cafe', state: 'idle', waits: ['qa'] }, false), false)
})

test('who waits says for whom, and an empty desk says who is away', () => {
  assert.equal(waitWords(['qa']), 'qa')
  assert.equal(waitWords(['qa', 'docs']), 'qa and docs')
  assert.equal(waitWords(['qa', 'docs', 'a', 'b', 'c']), 'qa, docs, a and 2 more')
  const now = 10 * 3600e3
  assert.equal(awayWords({ name: 'qa', about: 'Tests things', last: { label: 'Check it', at: now - 2 * 3600e3 } }, now), `qa is away and comes in for a job or a meeting\nLast job: Check it, ${span(2 * 3600e3)} ago\nTests things`)
  assert.equal(awayWords({ name: 'qa', last: null }, now), 'qa is away and comes in for a job or a meeting')
})

test('by night only the idle sit in the dark: not whoever waits for you, and nobody in a room that is lit', () => {
  // The one this tab exists to point at: a CEO who waits for you, whether or not another tab works.
  assert.equal(inTheDark({ kind: 'tab', place: 'ceo', state: 'waiting' }), false)
  assert.equal(inTheDark({ kind: 'tab', place: 'ceo', state: 'working' }), false)
  assert.equal(inTheDark({ kind: 'tab', place: 'ceo', state: 'idle' }), true)
  assert.equal(inTheDark({ place: 'desk', state: 'working' }), false)
  assert.equal(inTheDark({ place: 'desk', state: 'idle' }), true)
  // The cafeteria and the meeting room are lit as soon as one is in them: whoever is there is seen.
  for (const place of ['cafe', 'meeting']) assert.equal(inTheDark({ place, state: 'idle' }), false, place)
  // No lamp where the manager stands and none over HR's desk unless it pays.
  assert.equal(inTheDark({ kind: 'manager', place: 'manager', state: 'idle' }), true)
  assert.equal(inTheDark({ kind: 'hr', place: 'payroll', state: 'idle' }), true)
  assert.equal(inTheDark({ kind: 'hr', place: 'payroll', state: 'working' }), false)
})

test('how long: seconds never shown, hours when it gets there', () => {
  assert.equal(span(20_000), 'under 1 min')
  assert.equal(span(5 * 60_000), '5 min')
  assert.equal(span(125 * 60_000), '2 h 5 min')
  assert.equal(span(-5), 'under 1 min')
  assert.equal(span(50 * 3_600_000), '2 days')
})

test('a cloud over the first row leaves the room\'s name readable', () => {
  for (const spots of Object.values(layout(BIG, 700).spots)) assert.ok(spots[0].y - 99 >= 24, `cloud top at ${spots[0].y - 99}`)
})

test('someone given a job walks, although the meeting room just gained a chair', () => {
  const cafe = figure('staff:qa', 'cafe', 1, 1)
  const meeting = figure('staff:qa', 'meeting', 0, 1)
  const before = layout(model(), 900)
  const after = layout(model({ seats: { ceo: 1, cafe: 4, meeting: 1 } }), 900)
  assert.equal(floorKey(before, 0), floorKey(after, 0)) // the same furniture: nothing to redraw
  assert.equal(move(cafe, meeting, {}), 'walk')
  assert.equal(move(meeting, cafe, { redrawn: true }), 'walk') // even when a new row of desks redraws the floor
  assert.equal(move(cafe, cafe, { redrawn: true }), 'put') // its own chair moved with the room
  assert.equal(move(cafe, cafe, {}), 'stay')
  assert.equal(move(cafe, meeting, { resized: true, redrawn: true }), 'put') // a window being dragged is not a walk
  assert.notEqual(floorKey(before, 0), floorKey(layout(model({ desks: 20 }), 900), 0))
})

test('the meeting room: the biggest one, chairs for everyone round tables inside it', () => {
  for (const width of [560, 640, 860, 1000, 1240]) for (const chairs of [1, 6, 18, 28]) {
    const plan = layout(model({ seats: { ceo: 2, cafe: 4, meeting: chairs } }), width)
    const { ceo, cafe, meeting } = plan.rooms
    const all = plan.spots.meeting
    assert.ok(meeting.w > cafe.w && meeting.w > ceo.w, `${width}: ${[ceo.w, cafe.w, meeting.w]}`)
    assert.ok(all.length >= chairs, `${all.length} chairs for ${chairs} at ${width}`)
    assert.equal(new Set(all.map(s => `${s.x},${s.y}`)).size, all.length)
    for (const s of all) assert.ok(inside(s, meeting) && s.y + 20 <= meeting.h, JSON.stringify(s))
    for (const t of [plan.table]) {
      assert.ok(t.x > meeting.x + 30 && t.x + t.w < width - 6 && t.y > HEAD_ROOM && t.y + t.h < meeting.h - 40)
      // One side sits behind it, the other in front.
      assert.ok(all.some(s => s.side === 'far' && s.y > t.y && s.y < t.y + t.h) && all.some(s => s.side === 'near' && s.y > t.y + t.h))
    }
  }
})

test('the first ones into the meeting room do not sit elbow to elbow', () => {
  const [a, b, c] = layout(model(), 900).spots.meeting
  for (const [p, q] of [[a, b], [b, c], [a, c]]) assert.ok(p.y !== q.y || Math.abs(p.x - q.x) >= 100, JSON.stringify([p, q]))
})

test('HR\'s room stands in the corner, against two walls: salaries and skills side by side, and no desk under it', () => {
  for (const desks of [8, 9, 11, 15, 16, 17, 19, 24, 31]) for (const width of [560, 640, 860, 1000, 1240]) {
    const plan = layout(model({ desks }), width)
    const { rooms: { hr }, spots: { payroll: seats } } = plan
    assert.equal(seats.length, 2)
    for (const [i, s] of seats.entries()) if (i) assert.ok(s.y === seats[0].y && s.x - seats[i - 1].x >= 100, `${width}: their desks are 96 wide: ${JSON.stringify(seats)}`)
    assert.equal(hr.x + hr.w, plan.width)
    assert.equal(hr.y + hr.h, plan.height)
    assert.ok(hr.w === 220 && hr.h < 200, JSON.stringify(hr))
    for (const seat of seats) assert.ok(seat.x - 48 > hr.x + 2 && seat.x + 48 < width - 6 && seat.y - 60 > hr.y && seat.y + 32 < plan.height - 17, `${width} ${JSON.stringify([seat, hr])}`)
    // Its door stands open 14 px into the office.
    for (const d of plan.desks) assert.ok(d.x + Math.max(48, d.room / 2 - 4) <= hr.x - 14 || d.y + 62 <= hr.y - 5, `${desks} at ${width}: a desk at ${d.x},${d.y} in HR's room ${JSON.stringify(hr)}`)
    // On its wall, right of its name: the shelf, and the number beside it.
    const { shelf: b } = plan.wall
    assert.ok(b.x > hr.x + 40 && b.x + b.w + 50 < width - 6 && b.y > hr.y && b.y + b.h <= hr.y + 21, JSON.stringify([b, hr]))
    // Above it the desks go on to the wall: no column is lost to it.
    const rows = new Set(plan.desks.map(d => d.y)).size
    if (rows > 2) assert.ok(Math.max(...plan.desks.map(d => d.x)) > hr.x + 30, `${desks} at ${width}`)
    if (width === 860 && [16, 19].includes(desks)) assert.equal(rows, 3, `${desks} desks`) // nineteen stood in four rows beside a room for three people
  }
})

test('a call\'s line runs from phone to phone and crosses no face, no desk and no name', () => {
  for (const m of [model({ seats: { ceo: 1, cafe: 4, meeting: 12 } }), BIG, model({ manager: {} }), { ...BIG, manager: {} }]) for (const width of [560, 900, 1240]) {
    const plan = layout(m, width)
    const [hr] = plan.spots.payroll // salaries: the one of the two who calls
    const solid = [...plan.desks, ...plan.spots.payroll].flatMap(s => [
      { what: 'face', l: s.x - 12, r: s.x + 12, t: s.y - 56, b: s.y - 34 },
      { what: 'desk', l: s.x - 46, r: s.x + 46, t: s.y - 20, b: s.y + 30 },
      ...(s.place === 'payroll' ? [] : [{ what: 'name', l: s.x - (s.room - 8) / 2, r: s.x + (s.room - 8) / 2, t: s.y + 32, b: s.y + 62 }]),
    ])
    const { shelf: b } = plan.wall
    solid.push({ what: 'shelf', l: b.x, r: plan.width, t: b.y, b: b.y + b.h })
    solid.push({ what: 'sign', l: plan.rooms.hr.x + 14, r: plan.rooms.hr.x + 32, t: plan.rooms.hr.y + 4, b: plan.rooms.hr.y + 18 }, { what: 'sign', l: 14, r: 96, t: plan.rooms.work.y + 30, b: plan.rooms.work.y + 46 })
    for (const b of plan.spots.manager ? [standing(plan.spots.manager[0])] : []) solid.push({ what: 'manager', ...b }, { what: 'counter', ...counter(plan.spots.manager[0]) })
    const ends = [...plan.desks, hr, plan.spots.meeting[0], plan.spots.meeting[1]]
    for (const n of [1, 2, 3]) for (const a of ends) for (const b of ends) if (a !== b) {
      const way = line(plan, a, b, n)
      for (const [p, s] of [[way[0], a], [way[way.length - 1], b]]) assert.deepEqual([p.x, p.y], [s.x - 22, s.y - 70])
      for (let i = 1; i < way.length; i++) {
        const [p, q] = [way[i - 1], way[i]]
        assert.ok(p.x === q.x || p.y === q.y, 'straight along the gaps')
        assert.ok(Math.min(p.x, q.x) > 0 && Math.max(p.x, q.x) < width && Math.min(p.y, q.y) > 0)
        // The words for a fault are put together only when there is one: for the million pieces that are right they took most of this file's time.
        const o = solid.find(o => Math.max(p.x, q.x) > o.l && Math.min(p.x, q.x) < o.r && Math.max(p.y, q.y) > o.t && Math.min(p.y, q.y) < o.b)
        if (o) assert.fail(`${width}, call ${n}: a ${o.what} at ${JSON.stringify([o, p, q])}`)
      }
    }
  }
  assert.equal(wire([{ x: 0, y: 50 }, { x: 0, y: 0 }, { x: 80, y: 0 }]), 'M0 50L0 7Q0 0 7 0L80 0') // round corners
})

test('nobody walks across the meeting table', () => {
  const plan = layout(model({ seats: { ceo: 3, cafe: 4, meeting: 28 } }), 1000)
  for (const seat of plan.spots.meeting.keys()) for (const to of [plan.desks[0], plan.spots.ceo[0]]) {
    const way = route(plan, spotOf(plan, figure('a', 'meeting', seat)), to)
    for (let i = 1; i < way.length; i++) {
      const [p, q] = [way[i - 1], way[i]]
      // A walker's feet; behind the table the feet are under it, so only its lower part counts.
      for (const t of [plan.table]) assert.ok(!(Math.max(p.x, q.x) > t.x + 4 && Math.min(p.x, q.x) < t.x + t.w - 4 && Math.max(p.y, q.y) > t.y + 30 && Math.min(p.y, q.y) < t.y + t.h), `chair ${seat}: ${JSON.stringify([p, q])}`)
    }
  }
})

test('a big team gets a back row, not a second table: the office stays low', () => {
  const plan = layout(model({ desks: 17, seats: { ceo: 2, cafe: 4, meeting: 19 } }), 860) // a real repository, 26 Dec 2026
  assert.ok(plan.spots.meeting.length >= 19)
  assert.ok(plan.rooms.meeting.h <= 345, `${plan.rooms.meeting.h}`) // a second table made it 452
})

test('the manager sits behind a counter at the end of the corridor, clear of everybody, with room for a bubble', () => {
  const apart = (a, b, what) => assert.ok(a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t, `${what}: ${JSON.stringify([a, b])}`)
  for (const m of [model(), model({ desks: 12 }), BIG]) for (const width of [560, 640, 760, 900, 1000, 1240]) {
    const before = layout(m, width)
    const plan = layout({ ...m, manager: {} }, width)
    assert.equal(before.spots.manager, undefined)
    assert.ok(plan.height - before.height <= 56, 'the office stays low')
    assert.deepEqual(plan.rooms.meeting, before.rooms.meeting)
    const [spot] = plan.spots.manager
    const { bubble } = spot
    const body = standing(spot)
    const say = { l: bubble.x, r: bubble.x + bubble.w, t: bubble.y, b: bubble.y + bubble.h }
    const wall = plan.rooms.work.y + 20
    for (const [what, b] of [['body', body], ['counter', counter(spot)], ['bubble', say]]) {
      assert.ok(b.l > 100 && b.r <= plan.width - 6 && b.t >= wall, `${what} at ${width}: ${JSON.stringify(b)}`) // right of the sign, under the wall
      for (const d of plan.desks) apart(b, { l: d.x - 24, r: d.x + 42, t: d.y - 84, b: d.y + 62 }, `${what} and a desk at ${width}`)
    }
    // Whoever walks along the corridor has their feet below the counter.
    assert.ok(counter(spot).b < plan.corridor, 'nobody walks through the counter')
    apart(body, say, 'body and bubble')
    apart(counter(spot), say, 'counter and bubble')
    assert.ok(bubble.w >= 200 && bubble.h >= 72, JSON.stringify(bubble)) // at most this wide; three lines and the time are 72 high
    // As wide as `clear` it leaves the meeting room's doorway free: 24 to each side of its middle, and the post.
    const { door } = plan.rooms.meeting
    assert.ok(say.r - bubble.clear >= door.x + 28, `${width}: ${JSON.stringify([say, bubble.clear, door])}`)
    if (width >= 860) assert.ok(bubble.clear >= 125, `${width}: only ${bubble.clear} beside the doorway`)
    if (width >= 900) assert.ok(say.l > plan.rooms.meeting.x + 30, 'the lines from the meeting room stay in sight')
  }
})

test('the bubble is only as big as its words: beside the doorway where they fit there, or else as narrow as three lines allow', () => {
  // Words of 6 px a letter, broken between words as the page breaks them.
  const lines = text => width => {
    let [n, x] = [1, 0]
    for (const w of text.split(' ').map(t => t.length * 6)) {
      if (x && x + 6 + w > width) [n, x] = [n + 1, w]
      else x += (x ? 6 : 0) + w
    }
    return n
  }
  const calm = lines('Nobody waits for you, and no agent is silent or failed.') // 330 px in one line
  for (const [clear, most] of [[120, 400], [180, 400], [340, 400]]) {
    const w = fitting(calm, clear, most)
    assert.ok(w <= clear, `${w} of ${clear}`)
    assert.equal(calm(w), calm(clear), 'no more lines than it needs there')
    assert.ok(calm(w - 1) > calm(w), `${w}: one pixel less would break the words anew`)
  }
  assert.equal(fitting(lines('All calm.'), 300, 400), 54)
  // Too long for the place beside the doorway: three lines, and no wider than they need.
  const long = lines('In shop-app two agents may be on the same job, the check of the sign-out. Ask one of them.')
  const w = fitting(long, 130, 400)
  assert.ok(w > 130 && long(w) === 3 && long(w - 1) === 4, String(w))
  // No place there at all (a narrow window), and a text that three lines cannot hold: as wide as may be, the page cuts it.
  assert.ok(calm(fitting(calm, 0, 240)) === 3)
  assert.equal(fitting(lines('word '.repeat(90).trim()), 130, 400), 400)
  // A word is not broken to make it fit beside the doorway ("All cal m."): the page breaks one wherever it has to, so the longest one is told.
  const breaks = text => width => Math.ceil((text.length * 6) / width)
  assert.ok(fitting(breaks('All calm.'), 27, 240, 30) >= 30)
  assert.ok(fitting(breaks('All calm.'), 40, 240, 30) <= 40)
  assert.equal(fitting(breaks('x'.repeat(200)), 27, 240, 1200), 240) // a word longer than the bubble: broken after all
})

test('a manager who is switched off leaves by the gate, round the counter', () => {
  const plan = layout(model({ manager: {} }), 900)
  const [spot] = plan.spots.manager
  const way = route(plan, spot, plan.gate)
  assert.deepEqual([way[0], way.at(-1)], [spot, plan.gate].map(({ x, y }) => ({ x, y })))
  const c = counter(spot)
  for (let i = 1; i < way.length; i++) {
    const [p, q] = [way[i - 1], way[i]]
    assert.ok(q.x === p.x || q.y === p.y)
    // From the chair sideways, then down beside it: the feet never cross the counter's front.
    assert.ok(!(p.x === q.x && p.x > c.l && p.x < c.r && Math.max(p.y, q.y) > spot.y), `through the counter: ${JSON.stringify([p, q])}`)
  }
  assert.ok(way.some(p => p.y === plan.corridor))
})

test('what the manager says, in plain words, with the time', () => {
  const now = 1_800_000_000_000
  const waits = { kind: 'waits', repo: 'app', who: 'Build it', needs: 'a permission' }
  const lost = { kind: 'lost', repo: 'app', who: 'qa', task: 'Check the login', since: now - 3 * 60_000 }
  const silent = { kind: 'silent', repo: 'site', who: 'fixer', task: '', since: now - 12 * 60_000 }
  assert.equal(factWords(waits, now), 'app: “Build it” waits for a permission from you.')
  assert.equal(factWords({ ...waits, needs: 'you' }, now), 'app: “Build it” waits for you.')
  assert.equal(factWords(lost, now), 'app: qa did not finish “Check the login”.')
  assert.equal(factWords(silent, now), 'site: fixer has been silent for 12 min and may be stuck.')
  const word = { text: 'app: two agents may be on the same job.', at: now - 4 * 60_000 }
  assert.deepEqual(saying({ say: 'word', word, facts: [waits] }, now), { text: word.text, when: '4 min ago' })
  assert.deepEqual(saying({ say: 'word', word: { ...word, at: now - 9000 }, facts: [] }, now).when, 'just now')
  assert.deepEqual(saying({ say: 'facts', word, facts: [waits, silent, lost, lost] }, now), { text: `${factWords(waits, now)} ${factWords(silent, now)} And 2 more.`, when: 'now' })
  assert.deepEqual(saying({ say: 'calm', word, facts: [] }, now), { text: 'Nobody waits for you, and no agent is silent or failed.', when: 'now' })
})

test('under the picture: what Claude said last and what it cost, and never that it is asked when it is switched off', () => {
  const now = Date.parse('2026-12-26T12:00:00Z')
  const m = { facts: [], say: 'calm', limit: 60, calls: 0, tokens: 0 }
  const word = { text: 'All calm.', at: now - 4 * 60_000 }
  assert.match(asked(m, now).word, /^No word yet: Claude is asked when something new happens/)
  assert.match(asked({ ...m, calls: 2, tokens: 3300 }, now).cost, /^Today: 2 of 60 questions to Claude \(Haiku\), 3,300 tokens\. It is told names, job titles, tools and times, not the work itself/)
  assert.equal(asked({ ...m, word }, now).word, 'Last word, 4 min ago: All calm.')
  assert.equal(asked({ ...m, word, why: 'Timed out.' }, now).word, 'Claude could not be asked. Timed out.')
  // A daily limit of 0 switches the questions off: one line says so, and none beside it says the opposite.
  assert.equal(asked({ ...m, limit: 0 }, now).word, '')
  assert.equal(asked({ ...m, limit: 0, why: 'Timed out.' }, now).word, '')
  assert.match(asked({ ...m, limit: 0 }, now).cost, /^Claude is not asked: switched off in the settings\./)
  assert.equal(asked({ ...m, limit: 0, word }, now).word, 'Last word, 4 min ago: All calm.')
})

test('someone who walks up shows their back, down their face, and sideways looks where they go', () => {
  const p = { x: 100, y: 100 }
  assert.equal(facing(p, { x: 100, y: 20 }), 'up')
  assert.equal(facing(p, { x: 100, y: 200 }), 'down')
  assert.equal(facing(p, { x: 20, y: 100 }), 'left')
  assert.equal(facing(p, { x: 200, y: 100 }), 'right')
  // From the cafeteria's door to the machine is a slant: up, unless it is nearly level.
  assert.equal(facing(p, { x: 170, y: 20 }), 'up')
  assert.equal(facing(p, { x: 200, y: 80 }), 'right')
  // From a desk to the cafeteria: along the row, up the aisle, along the corridor, up through the door.
  const plan = layout(model(), 900)
  const way = route(plan, plan.desks[7], plan.machine)
  assert.deepEqual(way.slice(1).map((q, i) => facing(way[i], q)), ['left', 'up', 'left', 'up', 'up'])
})

test('on which leg of the way someone is: at a corner already on the next one, and never past the last', () => {
  const far = [0, 70, 300, 500] // how far each corner is from the start
  assert.deepEqual([0, 69.9, 70, 299, 300, 500, 900].map(walked => legAt(far, walked)), [1, 1, 2, 2, 3, 3, 3])
  assert.equal(legAt([0, 40], 20), 1)
  // Up the aisle the back shows from the corner on, however late the picture is drawn.
  const plan = layout(model(), 900)
  const way = route(plan, plan.desks[7], plan.machine)
  const reach = way.map((q, i) => way.slice(1, i + 1).reduce((s, r, k) => s + Math.hypot(r.x - way[k].x, r.y - way[k].y), 0))
  const looks = walked => { const i = legAt(reach, walked); return facing(way[i - 1], way[i]) }
  assert.deepEqual([looks(reach[1] - 1), looks(reach[1]), looks(reach[1] + 30)], ['left', 'up', 'up'])
})

test('the coffee machine: a place beside it for whoever is next, and a short queue, inside the cafeteria', () => {
  for (const width of [560, 760, 900, 1000, 1240]) {
    const plan = layout(model(), width)
    const { cafe } = plan.rooms
    const [counter] = [cafe.x + cafe.w - 104]
    assert.equal(plan.machine.place, 'cafe') // so the way there leads through the door
    assert.ok(plan.machine.x + 17 <= counter + 12, 'it does not hide the machine')
    for (let k = 0; k < 4; k++) {
      const q = inLine(plan, k)
      assert.ok(q.x >= cafe.x + 20 && q.y > 60 && q.y < plan.spots.cafe[0].y, `${width}: ${JSON.stringify(q)}`)
    }
    assert.ok(inLine(plan, 0).x - inLine(plan, 1).x >= 28)
  }
})

test('the wall board with the limits hangs on the meeting room\'s back wall, clear of its sign and of every window', () => {
  for (const width of [560, 640, 760, 860, 900, 1000, 1100, 1240]) for (const m of [model(), BIG]) {
    const plan = layout(m, width)
    const { meeting, cafe } = plan.rooms
    const { board: b, windows } = plan.wall
    const frame = { l: b.x - 2, r: b.x + b.w + 2, t: b.y - 2, b: b.y + b.h + 2 }
    assert.ok(frame.t >= 2 && frame.b <= 29, `${width}: on the wall, over its skirting: ${JSON.stringify(frame)}`)
    assert.ok(frame.l >= meeting.x + 100, `${width}: right of the room's sign`)
    assert.ok(frame.r <= plan.width - 10, `${width}: left of the outer wall`)
    assert.ok(b.w >= 120, 'room for two bars with their numbers')
    for (const [i, x] of windows.entries()) {
      const [l, r] = [x - 2, x + 58]
      const room = x < meeting.x ? cafe : meeting
      assert.ok(r <= frame.l - 8 || l >= frame.r + 8, `${width}: a window at ${x} under the board`)
      assert.ok(l >= room.x + 100 && r <= room.x + room.w - 8, `${width}: a window at ${x} over its room's sign or outside the room`)
      if (i) assert.ok(x - windows[i - 1] >= 62, `${width}: two windows in one place`)
    }
  }
  // The board grew sideways, and no window was lost to it at the widths seen so far: the windows move a little closer together instead.
  assert.deepEqual([900, 960, 1000, 1240].map(width => layout(model(), width).wall.windows.length), [3, 4, 4, 6])
})

test('the limits on the wall board: two bars with their numbers, and all of it in words', () => {
  const now = Date.parse('2026-12-26T12:00:00Z')
  const limits = { five: { percent: 18, resetsAt: '2026-12-26T16:12:00Z' }, week: { percent: 77, resetsAt: '2026-12-29T14:00:00Z' }, at: now - 3 * 60_000 }
  assert.deepEqual(board(limits, now), {
    bars: [{ key: 'five', label: '5h', share: 0.18, text: '18%', high: false }, { key: 'week', label: '7d', share: 0.77, text: '77%', high: false }],
    words: 'Your limits, read 3 min ago: 5-hour 18% used, resets in 4 h 12 min. Weekly 77% used, resets in 3 days.',
  })
  // A reset that has passed since the reading: empty, as the status bar shows it, and never the old number.
  const past = board({ ...limits, week: { percent: 77, resetsAt: '2026-12-26T11:30:00Z' } }, now)
  assert.deepEqual(past.bars[1], { key: 'week', label: '7d', share: 0, text: '0%', high: false })
  assert.match(past.words, /Weekly 0% used: it has reset since\.$/)
  // Over the limit: the bar is full, the number is the real one. Fractions are rounded, nonsense is empty.
  assert.deepEqual(board({ ...limits, five: { percent: 104.4 } }, now).bars[0], { key: 'five', label: '5h', share: 1, text: '104%', high: true })
  assert.match(board({ ...limits, five: { percent: 104.4 } }, now).words, /5-hour 104% used\. Weekly/)
  assert.deepEqual(board({ ...limits, five: { percent: -3 } }, now).bars[0], { key: 'five', label: '5h', share: 0, text: '0%', high: false })
  // One of the two was not read: its row stays, and says so.
  const half = board({ week: limits.week, at: now - 20_000 }, now)
  assert.deepEqual(half.bars[0], { key: 'five', label: '5h', share: 0, text: '–', high: false })
  assert.equal(half.words, 'Your limits, read just now: 5-hour not read. Weekly 77% used, resets in 3 days.')
  // No reading at all: no bars, and the words say why.
  assert.deepEqual(board(undefined, now), { bars: [], words: 'No reading of your limits yet: the status bar gets one with Claude\'s next reply.' })
  // When it was read is not always known.
  assert.match(board({ five: limits.five, week: limits.week }, now).words, /^Your limits: 5-hour 18% used/)
})

test('near a limit the board says when it resets, from the same level and in the same words as the status bar; from 90% its row is dark', () => {
  const now = Date.parse('2026-12-26T12:00:00Z')
  const at = (percent, minutes) => {
    const resetsAt = minutes === undefined ? undefined : new Date(now + minutes * 60_000).toISOString()
    const [bar] = board({ five: { percent, resetsAt }, at: now }, now).bars
    const bars = status.statusText([{ kind: 'five_hour', label: '5h', percentUsed: percent, resetsAt }], undefined, now)
    assert.equal(`5h ${bar.text}`, bars, `the status bar says "${bars}"`)
    return [bar.text, bar.high]
  }
  assert.deepEqual(at(79, 47), ['79%', false])
  assert.deepEqual(at(80, 47), ['80% ↻47m', false])
  assert.deepEqual(at(89, 125), ['89% ↻2h05m', false])
  assert.deepEqual(at(90, 125), ['90% ↻2h05m', true])
  assert.deepEqual(at(100, 3 * 1440 + 125), ['100% ↻3d2h', true])
  assert.deepEqual([status.NEAR, status.BAD], [80, 90])
  for (const m of [0.2, 1, 59, 59.5, 60, 61, 1439, 1440, 1500, 10_000]) at(95, m)
  // It has reset since, or nobody knows when it will: no time.
  assert.deepEqual(at(95, -1), ['0%', false])
  assert.deepEqual(at(95, undefined), ['95%', true])
})

test('plain laptops: no maker and no mark on them, in the drawing or in the words', () => {
  for (const file of ['../media/office.js', '../media/office.css', './panel.js']) assert.doesNotMatch(require('node:fs').readFileSync(require.resolve(file), 'utf8'), /apple|\bmacs?\b/i, file)
})

test('the shelf in HR\'s room: a book for each skill the repository has, twelve at most, and the number beside it', () => {
  assert.deepEqual([0, 1, 12, 34].map(count => shelf({ count })), [{ books: 0, text: 'no skills' }, { books: 1, text: '1 skill' }, { books: 12, text: '12 skills' }, { books: 12, text: '34 skills' }])
  assert.deepEqual(shelf(undefined), { books: 0, text: '' }) // nothing read: nothing said
})

test('the skills in words: how many, the last one changed, the last one loaded today', () => {
  const now = Date.parse('2026-12-28T12:00:00Z')
  const changed = { name: 'ship', at: now - 50 * 3_600_000 }
  const loaded = { name: 'superpowers:brainstorming', at: now - 4 * 60_000 }
  assert.equal(skillWords({ count: 17, changed, loaded }, now), 'Skills: this repository has 17 of its own, the last one changed 2 days ago (ship). Last loaded by an open tab today: superpowers:brainstorming, 4 min ago.')
  assert.equal(skillWords({ count: 1, changed }, now), 'Skills: this repository has 1 of its own, changed 2 days ago (ship). No open tab has loaded one today.')
  assert.equal(skillWords({ count: 0 }, now), 'Skills: this repository has none of its own (.claude/skills). No open tab has loaded one today.')
  assert.equal(skillWords(undefined, now), '')
})

test('the pile on a desk: a folder for each job finished today, five at most, then the number', () => {
  assert.deepEqual([0, 1, 5, 6, 128].map(pile), [{ folders: 0, number: '' }, { folders: 1, number: '' }, { folders: 5, number: '' }, { folders: 5, number: '6' }, { folders: 5, number: '128' }])
  assert.deepEqual([undefined, -2, 2.9].map(pile), [{ folders: 0, number: '' }, { folders: 0, number: '' }, { folders: 2, number: '' }])
  // In words, for the desk's tooltip: a closed tab's jobs are not among them.
  assert.deepEqual([0, 1, 12].map(finished), ['', '1 job finished today, in the open tabs', '12 jobs finished today, in the open tabs'])
  // And below the picture, in the order of the desks.
  assert.equal(doneWords({ plates: ['fixer', 'qa', '', 'writer'], piles: [7, 1, 0, 0], done: { total: 14, others: 6 } }), 'Finished today, in the open tabs: 14 jobs. fixer 7, qa 1, other agents 6.')
  assert.equal(doneWords({ plates: ['fixer'], piles: [1], done: { total: 1, others: 0 } }), 'Finished today, in the open tabs: 1 job. fixer 1.')
  assert.equal(doneWords({ plates: [''], piles: [0], done: { total: 3, others: 3 } }), 'Finished today, in the open tabs: 3 jobs. other agents 3.')
  assert.equal(doneWords({ plates: [''], piles: [0], done: { total: 0, others: 0 } }), '')
  assert.equal(doneWords({ plates: [] }), '')
})
