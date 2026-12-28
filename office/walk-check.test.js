// How the picture tool judges a walk from the frames a page kept (tools/walk-check.js): whoever goes up shows the back, whoever comes
// down the face, on a fast computer and on a slow one.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { facing } = require('../media/office.js')
const { walkFaults } = require('../tools/walk-check.js')

const SPEED = 230 // pixels a second, as in the page
// From a desk to the coffee machine: to the aisle, up it, along the corridor, up through the door.
const TO_THE_MACHINE = [{ x: 250, y: 450 }, { x: 197, y: 450 }, { x: 197, y: 300 }, { x: 286, y: 300 }, { x: 286, y: 78 }]

/**
 * The frames the tool keeps of one walk on a page that draws every `gap` ms. The page turns the figure in the picture in which it has
 * passed a corner, or `turnsLate` pictures after it. The tool reads each picture before the page has turned anyone in it: where the
 * figure is now, and the side it showed in the picture before. On the way the figure bobs up and down by 2 px.
 */
function kept(path, gap, turnsLate = 0) {
  const far = [0]
  for (let i = 1; i < path.length; i++) far.push(far[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y))
  const at = d => {
    let i = 1
    while (i < far.length - 1 && far[i] <= d) i++
    const part = (d - far[i - 1]) / (far[i] - far[i - 1])
    return { leg: i, x: path[i - 1].x + (path[i].x - path[i - 1].x) * part, y: path[i - 1].y + (path[i].y - path[i - 1].y) * part }
  }
  const frames = []
  const legs = []
  for (let k = 0; (k * gap * SPEED) / 1000 <= far.at(-1); k++) {
    const { leg, x, y } = at((k * gap * SPEED) / 1000)
    legs.push(leg)
    const shown = legs[Math.max(0, k - 1 - turnsLate)] // the leg the page had turned the figure to, one picture ago
    const bob = 1 - Math.cos((k * gap * Math.PI) / 210)
    frames.push({ t: k * gap, x, y: y - bob, walks: true, back: facing(path[shown - 1], path[shown]) === 'up' })
  }
  return frames
}

for (const gap of [17, 35, 60, 90, 150]) {
  test(`a page that turns everyone with the picture is right, drawing every ${gap} ms`, () => {
    const { up, faults } = walkFaults({ fixer: kept(TO_THE_MACHINE, gap), back: kept([...TO_THE_MACHINE].reverse(), gap) })
    assert.deepEqual(faults, [])
    assert.ok(up > 0, 'someone was seen walking up')
  })
}

test('a short step sideways between two ways up is no fault, wherever the pictures fall', () => {
  // From the aisle at 298 to the door at 286: over in 52 ms, so a slow page has one picture of it or none, and the face it shows there is right.
  for (const gap of [35, 50, 80, 110, 150, 200]) for (let low = 600; low < 650; low++) {
    const path = [{ x: 359, y: low }, { x: 298, y: low }, { x: 298, y: 408 }, { x: 286, y: 408 }, { x: 286, y: 278 }, { x: 294, y: 78 }]
    assert.deepEqual(walkFaults({ fixer: kept(path, gap), back: kept([...path].reverse(), gap) }).faults, [], `${gap} ms, from ${low}`)
    assert.equal(walkFaults({ fixer: kept(path, gap, 2) }).faults.length, 1, `two pictures late, ${gap} ms, from ${low}`)
  }
})

test('a page that turns two pictures late is caught, on the way up and on the way down', () => {
  const up = walkFaults({ fixer: kept(TO_THE_MACHINE, 35, 2) })
  assert.equal(up.faults.length, 1)
  assert.match(up.faults[0], /^fixer walks up with the face to us at 197,\d+$/)
  // Sideways and down both show the face: the back on the way down is seen only on whoever turns round.
  const down = walkFaults({ fixer: kept([{ x: 197, y: 450 }, { x: 197, y: 250 }, { x: 197, y: 450 }], 35, 2) })
  assert.match(down.faults[0], /^fixer walks down with the back to us at 197,\d+$/)
})

test('one picture late is caught too, where the step round the corner already goes up', () => {
  assert.equal(walkFaults({ fixer: kept(TO_THE_MACHINE, 35, 1) }).faults.length, 1)
})

test('whoever walks sideways is not judged, however they bob', () => {
  for (const gap of [17, 35, 60]) {
    const { up, faults } = walkFaults({ fixer: kept([{ x: 100, y: 300 }, { x: 700, y: 300 }], gap) })
    assert.deepEqual([up, faults], [0, []])
  }
})

test('nobody is judged while standing', () => {
  const standing = kept(TO_THE_MACHINE, 35, 9).map(f => ({ ...f, walks: false }))
  assert.deepEqual(walkFaults({ fixer: standing }), { up: 0, faults: [] })
})

test('two pictures read one right after the other are no jump: the time each stands for counts', () => {
  const frames = kept([{ x: 197, y: 600 }, { x: 197, y: 100 }], 135).map((f, k) => ({ ...f, at: f.t, t: k % 2 ? f.t - 122 : f.t }))
  assert.deepEqual(walkFaults({ fixer: frames }).faults, [])
  assert.match(walkFaults({ fixer: frames.map(f => ({ ...f, at: undefined })) }).faults[0], /jumps/) // read by the tool's own clock they would be one
})

test('a jump on the way is caught', () => {
  const frames = kept([{ x: 197, y: 600 }, { x: 197, y: 100 }], 35)
  for (const f of frames.slice(8)) f.y -= 120
  assert.match(walkFaults({ fixer: frames }).faults[0], /^fixer jumps at 197,\d+$/)
})
