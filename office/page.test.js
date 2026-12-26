// The page's arithmetic: where rooms, desks and figures go, and the way someone walks.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { doing, floorKey, layout, line, move, route, span, spotOf, wire } = require('../media/office.js')

const figure = (key, place, seat, desk) => ({ key, place, seat, desk })
const model = (over = {}) => ({ desks: 8, plates: Array(8).fill(''), seats: { ceo: 1, cafe: 4, meeting: 0 }, figures: [], ...over })
const inside = (p, r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h
const HEAD_ROOM = 32 + 60 // the back wall, and the heads of those behind the table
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

test('eight desks stand in two rows of four, as sketched', () => {
  const plan = layout(model(), 900)
  assert.equal(new Set(plan.desks.map(d => d.y)).size, 2)
  assert.equal(new Set(plan.desks.map(d => d.x)).size, 4)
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

test('HR\'s small room stands in the corner, against two walls, and takes the place of one desk', () => {
  for (const desks of [8, 9, 16, 17, 24, 31]) for (const width of [560, 860, 1000, 1240]) {
    const plan = layout(model({ desks }), width)
    const { rooms: { hr }, spots: { payroll: [seat] } } = plan
    assert.equal(hr.x + hr.w, plan.width)
    assert.equal(hr.y + hr.h, plan.height)
    assert.ok(hr.w <= 132 && hr.h < 200, JSON.stringify(hr))
    assert.ok(seat.x - 48 > hr.x + 2 && seat.x + 48 < width - 6 && seat.y - 60 > hr.y && seat.y + 32 < plan.height - 17, `${width} ${JSON.stringify([seat, hr])}`)
    for (const d of plan.desks) assert.ok(d.x + 48 <= hr.x || d.y + 62 <= hr.y, `${desks} at ${width}: a desk at ${d.x},${d.y} in HR's room ${JSON.stringify(hr)}`)
    // Above it the desks go on to the wall: no column is lost to it.
    const across = new Set(plan.desks.map(d => d.x)).size
    const rows = new Set(plan.desks.map(d => d.y)).size
    if (rows > 2) assert.ok(Math.max(...plan.desks.map(d => d.x)) > hr.x + 30, `${desks} at ${width}`)
    if (width === 860 && desks === 16) assert.ok(across >= 7, `${across} side by side`) // six before
  }
})

test('a call\'s line runs from phone to phone and crosses no face, no desk and no name', () => {
  for (const m of [model({ seats: { ceo: 1, cafe: 4, meeting: 12 } }), BIG]) for (const width of [560, 900, 1240]) {
    const plan = layout(m, width)
    const hr = plan.spots.payroll[0]
    const solid = [...plan.desks, hr].flatMap(s => [
      { what: 'face', l: s.x - 12, r: s.x + 12, t: s.y - 56, b: s.y - 34 },
      { what: 'desk', l: s.x - 46, r: s.x + 46, t: s.y - 20, b: s.y + 30 },
      ...(s === hr ? [] : [{ what: 'name', l: s.x - (s.room - 8) / 2, r: s.x + (s.room - 8) / 2, t: s.y + 32, b: s.y + 62 }]),
    ])
    solid.push({ what: 'sign', l: plan.rooms.hr.x + 14, r: plan.rooms.hr.x + 32, t: plan.rooms.hr.y + 4, b: plan.rooms.hr.y + 18 }, { what: 'sign', l: 14, r: 96, t: plan.rooms.work.y + 30, b: plan.rooms.work.y + 46 })
    const ends = [...plan.desks, hr, plan.spots.meeting[0], plan.spots.meeting[1]]
    for (const n of [1, 2, 3]) for (const a of ends) for (const b of ends) if (a !== b) {
      const way = line(plan, a, b, n)
      for (const [p, s] of [[way[0], a], [way[way.length - 1], b]]) assert.deepEqual([p.x, p.y], [s.x - 22, s.y - 70])
      for (let i = 1; i < way.length; i++) {
        const [p, q] = [way[i - 1], way[i]]
        assert.ok(p.x === q.x || p.y === q.y, 'straight along the gaps')
        assert.ok(Math.min(p.x, q.x) > 0 && Math.max(p.x, q.x) < width && Math.min(p.y, q.y) > 0)
        for (const o of solid) assert.ok(!(Math.max(p.x, q.x) > o.l && Math.min(p.x, q.x) < o.r && Math.max(p.y, q.y) > o.t && Math.min(p.y, q.y) < o.b), `${width}, call ${n}: a ${o.what} at ${JSON.stringify([o, p, q])}`)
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
