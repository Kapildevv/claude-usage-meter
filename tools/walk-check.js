// Who shows the wrong side on a walk, from the frames tools/office-look.js keeps of a page: for each figure a list of
// { t, at, x, y, walks, back }, one per picture the page drew: `t` is when the tool read it, `at` the time the picture itself stands for (the
// page's own clock, which the walk follows). Up the back is seen, down the face. How far someone got is measured against `at`: a slowed page
// hands the tool two pictures 13 ms apart that lie 135 ms apart, and 31 px in between are no jump.
//
// The tool reads a picture before the page has turned anyone in it, so `back` is the side shown in the picture before, at the place
// the figure had then. A step is therefore judged only between two steps that go the same way, and only when it goes on in the line of the next
// one: then both of its ends lie on one leg of the way, and the side read at its end is the side that was shown at its start.
// Judged so, a page that turns everyone with the picture is right however slowly it draws, and one that turns late is wrong by every picture it is late.
//
// Until 0.13.0 the step was judged by whichever way the frames four before and three after it went, and 60 ms of the wrong side were let
// pass. While someone walks sideways the bob of the walk (2 px up and down) decides that at random, so the first step round a corner was
// judged half the time, with the side of the leg before; and one picture of a slowed page takes longer than 60 ms. Measured on
// 27 Dec 2026 (0.12.0, the page slowed 3, 6 and 12 times): complaints in 0 of 3 runs, 2 of 16 and 7 of 11, while in every frame complained
// about the page had drawn the right side. 0.10.0, which did turn late, was caught in 3 of 6 pages by the old rule and in 6 of 6 by this one.
//
// Until 0.15.0 the line was not asked for. From the desk of one agent the way to the coffee machine goes up, 12 px sideways and up again. A slow page
// draws one picture on those 12 px, with the face, as it should, and the steps before and after it both go up. So a page that was
// right was complained about in up to 11% of slow walks played without a browser, and on 29 Dec 2026 in 3 runs of 5, always at that corner.
'use strict'

const BOB = 0.04 // px per ms: the walk's bob moves a figure by 0.02 at most, a walker goes 0.1 or more
const between = (p, q) => (q.at ?? q.t) - (p.at ?? p.t)

/** -1 for a step up, 1 for a step down, 0 for any other. */
function way(p, q) {
  const [dx, dy] = [q.x - p.x, q.y - p.y]
  return Math.abs(dy) > Math.max(0.5, BOB * between(p, q)) && Math.abs(dy) >= Math.abs(dx) * 0.6 ? Math.sign(dy) : 0
}

/** Whether the step from a to b leaves the line of the next one: a was still on another leg. What the bob adds on a slanted leg is let pass. */
function strays(a, b, after) {
  const slant = (after.x - b.x) / (after.y - b.y)
  return Math.abs(b.x - a.x - slant * (b.y - a.y)) > 0.1 + 2.2 * Math.abs(slant)
}

/** How many steps up were judged, and what is wrong: at most one complaint for each figure. */
function walkFaults(trail) {
  let up = 0
  const faults = []
  for (const [name, t] of Object.entries(trail)) {
    for (let i = 2; i < t.length - 1; i++) {
      const [before, a, b, after] = [t[i - 2], t[i - 1], t[i], t[i + 1]]
      if (!before.walks || !a.walks || !b.walks || !after.walks) continue
      const dir = way(a, b)
      if (!dir || way(before, a) !== dir || way(b, after) !== dir || strays(a, b, after)) continue
      const at = `${Math.round(b.x)},${Math.round(b.y)}`
      if (dir < 0) up++
      if (dir < 0 ? !b.back : b.back) {
        faults.push(`${name} walks ${dir < 0 ? 'up with the face' : 'down with the back'} to us at ${at}`)
        break
      }
      if (Math.hypot(b.x - a.x, b.y - a.y) >= 20 + 0.6 * between(a, b)) {
        faults.push(`${name} jumps at ${at}`)
        break
      }
    }
  }
  return { up, faults }
}

module.exports = { walkFaults }
