// The Office tab's page. The top half is arithmetic (where everything stands, how someone walks there) and is
// tested in node; the bottom half draws. Every name and label goes in as text, never as markup.
'use strict'
;(() => {
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
  const HEAD = 30 // a room's sign
  const FEET = 94 // from the sign to the feet of the first row, a cloud between them
  const ROW = { ceo: 134, cafe: 106 }
  const CELL = { ceo: 100, cafe: 76, meeting: 54 }
  const UNDER = { ceo: 66, cafe: 48 } // below the feet of the last row: the names, and in the CEO's office the desk
  const LANE = 36 // the way round the meeting table, along the left wall
  const ACROSS = 112 // from the feet behind the meeting table to the feet in front of it
  const BACK_ROW = 82 // a figure, and the small cloud over it
  const CORRIDOR = 74
  const DESK_ROW = 158 // a name in two lines, under it the lines of the calls and the cloud of whoever sits in the next row
  const LEFT = 56 // the way up from the gate, left of the desks
  const HR = 220 // HR's room, in the corner at the bottom right: two desks side by side
  const HR_WALL = 24
  const GATE_X = 36
  const COUNTER = 104 // from the cafeteria's right wall to the left end of its counter, where the machine stands
  const MANAGER = 56 // what the corridor gains in height for the manager's counter and the speech bubble
  const BUBBLE = 72 // three lines and the time
  const SHELF = 12 // books on the shelf in HR's room; from the next skill on only the number tells
  const BOARD = 132 // the board with the limits on the meeting room's wall: two bars with their numbers

  /**
   * Chairs on both sides of one long table, and back rows in front of it for a big team. In the order they fill:
   * at the table every other chair first, from the middle.
   */
  function meetingRoom(room, chairs) {
    const cols = Math.max(3, Math.floor((room.w - LANE - 16) / CELL.meeting))
    const cell = (room.w - LANE - 16) / cols
    const mid = Math.floor((cols - 1) / 2)
    const order = Array.from({ length: cols }, (_, i) => i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b)
    const rows = Math.max(2, Math.ceil(chairs / cols))
    const far = HEAD + FEET
    const chair = (row, i) => ({ place: 'meeting', side: row ? 'near' : 'far', x: Math.round(room.x + LANE + cell * (i + 0.5)), y: row ? far + ACROSS + (row - 1) * BACK_ROW : far, room: cell, last: row === rows - 1 })
    const spots = []
    for (const odd of [0, 1]) for (const row of [0, 1]) for (const i of order) if (Math.abs(i - mid) % 2 === (row ? 1 - odd : odd)) spots.push(chair(row, i))
    for (let row = 2; row < rows; row++) for (const i of order) spots.push(chair(row, i))
    const table = { x: Math.round(room.x + LANE + cell / 2 - 26), y: far - 18, w: Math.round((cols - 1) * cell + 52), h: 108, cols, cell }
    return { table, spots, high: far + ACROSS + (rows - 2) * BACK_ROW + 22 }
  }

  /** The floor plan for a model at a width: rooms, chairs, desks, doors and the gate, in pixels. Spots are feet. */
  function layout(model, available) {
    const width = Math.round(clamp(available, 560, 1240))
    // The meeting room gets what the others can spare.
    const ceoW = clamp(Math.round(width * 0.18), 136, 184)
    const cafeW = width >= 1100 ? 328 : width >= 900 ? 240 : 170
    const rooms = {}
    let x = 0
    for (const [place, w] of [['ceo', ceoW], ['cafe', cafeW], ['meeting', width - ceoW - cafeW]]) {
      rooms[place] = { x, y: 0, w, door: { x: Math.round(x + w / 2) } }
      x += w
    }
    const { table, spots: chairs, high: tall } = meetingRoom(rooms.meeting, model.seats.meeting)
    const spots = { meeting: chairs }
    let high = tall
    for (const place of ['ceo', 'cafe']) {
      const r = rooms[place]
      const cols = Math.max(1, Math.floor((r.w - 12) / CELL[place]))
      const cell = (r.w - 12) / cols
      const count = Math.max(1, model.seats[place])
      spots[place] = Array.from({ length: count }, (_, i) => ({ place, x: Math.round(r.x + 6 + cell * ((i % cols) + 0.5)), y: HEAD + FEET + Math.floor(i / cols) * ROW[place], room: cell }))
      r.cols = cols
      high = Math.max(high, HEAD + FEET + (Math.ceil(count / cols) - 1) * ROW[place] + UNDER[place])
    }
    for (const r of Object.values(rooms)) {
      r.h = high
      r.door.y = high
    }

    // The desks have the whole width. HR's room takes the last places of the last row, as many as it needs with its open door. Of the ways
    // to set them the one with the fewest rows, and of those the one with the most room for each desk.
    const area = width - LEFT - 16
    const most = Math.floor(area / 108)
    const ways = Array.from({ length: most }, (_, i) => i + 1).filter(n => n >= Math.min(5, most)).map(n => {
      const wide = Math.min(200, area / n)
      const taken = Math.ceil((HR - 4 - (area - wide * n) / 2) / wide)
      return { cols: n, cell: wide, taken, rows: Math.max(2, Math.ceil((model.desks + taken) / n)) }
    })
    const { cols, cell, taken, rows } = ways.reduce((best, way) => (way.rows < best.rows ? way : best))
    const from = LEFT + (area - cell * cols) / 2
    const corridor = high + CORRIDOR + (model.manager ? MANAGER : 0)
    const desks = Array.from({ length: model.desks }, (_, i) => ({
      place: 'desk',
      x: Math.round(from + cell * ((i % cols) + 0.5)),
      y: corridor + 72 + Math.floor(i / cols) * DESK_ROW,
      aisle: Math.round(from + cell * (i % cols)),
      room: cell,
    }))
    const last = corridor + 72 + (rows - 1) * DESK_ROW
    const bottom = last + 88
    const height = bottom + 24
    const aisle = Math.round(from + cell * (cols - taken)) // the gap beside its door
    const hrX = width - HR
    rooms.work = { x: 0, y: high, w: width, h: height - high }
    rooms.hr = { x: hrX, y: last - 76, w: width - hrX, h: height - last + 76 }
    // Salaries, whose line goes up between the room's sign and the shelf, and skills.
    spots.payroll = [54, 157].map(dx => ({ place: 'payroll', x: hrX + 3 + dx, y: last + 24, row: last, aisle, room: 104 }))
    // The manager sits behind a counter at the end of the corridor, under the wall. The bubble is as big as its words (fitting): `clear` wide it leaves
    // the meeting room's doorway free, and at most it reaches back as far as that room's lines.
    if (model.manager) {
      const x = width - 50
      const right = x - 46
      const w = clamp(right - rooms.meeting.x - 40, 240, 460)
      spots.manager = [{ place: 'manager', x, y: high + 82, room: 84, bubble: { x: right - w, y: high + 26, w, h: BUBBLE, clear: Math.max(0, right - rooms.meeting.door.x - 28) } }]
    }
    const machine = { place: 'cafe', x: rooms.cafe.x + rooms.cafe.w - COUNTER - 8, y: 78, room: 40 }
    // On the back wall: the board at the right end of the meeting room, and as many windows as fit between it and the room's sign, a little closer
    // together where that saves one. A window is 60 wide with its frame.
    const board = { x: rooms.meeting.x + rooms.meeting.w - BOARD - 16, y: 5, w: BOARD, h: 21 }
    const [first, free] = [rooms.meeting.x + 110, board.x - 12 - (rooms.meeting.x + 108)]
    const count = clamp(Math.floor((free + 12) / 72), 0, 5)
    const step = count > 1 ? Math.min(74, (free - 60) / (count - 1)) : 0
    const inCafe = Array.from({ length: clamp(Math.floor((rooms.cafe.w - 250) / 74), 0, 3) }, (_, i) => rooms.cafe.x + 112 + i * 74)
    // On the wall of HR's room, clear of the line that goes up from the phone of salaries. Room for twelve books, and beside it for the number.
    const shelf = { x: width - 152, y: rooms.hr.y + 2, w: SHELF * 6.4 + 6, h: 18 }
    const wall = { board, shelf, windows: [...inCafe, ...Array.from({ length: count }, (_, i) => Math.round(first + i * step))] }
    return { width, height, rooms, spots, desks, table, machine, wall, corridor, bottom, gate: { place: 'gate', x: GATE_X, y: bottom }, outside: { place: 'gate', x: GATE_X, y: height + 70 } }
  }

  function spotOf(plan, f) {
    if (f.place === 'desk') return plan.desks[f.desk % plan.desks.length]
    const seats = plan.spots[f.place]
    return seats[(f.seat ?? 0) % seats.length]
  }

  /** Where the k-th in line for a coffee stands; the first one beside the machine. */
  const inLine = (plan, k) => ({ ...plan.machine, x: Math.max(plan.rooms.cafe.x + 22, plan.machine.x - 30 * k) })

  /** Which way someone looks who walks from p to q. */
  function facing(p, q) {
    const [dx, dy] = [q.x - p.x, q.y - p.y]
    if (Math.abs(dy) * 2 >= Math.abs(dx)) return dy < 0 ? 'up' : 'down'
    return dx < 0 ? 'left' : 'right'
  }

  /** On which leg of the way someone is who has walked so far, given how far each corner is from the start. At a corner: already the next leg. */
  function legAt(far, walked) {
    let i = 1
    while (i < far.length - 1 && far[i] <= walked) i++
    return i
  }

  /** The way from one spot to another: round the table, out of the door, along the corridor, down the aisle beside the desk. */
  function route(plan, a, b) {
    const below = s => s.place === 'desk'
    const low = (a.place === 'gate' && below(b)) || (below(a) && b.place === 'gate')
    const out = s => {
      if (below(s)) return [{ x: s.aisle, y: s.y }, { x: s.aisle, y: low ? plan.bottom : plan.corridor }]
      if (s.place === 'gate') return low ? [] : [{ x: s.x, y: plan.corridor }]
      if (s.place === 'manager') return [{ x: s.x - 56, y: s.y }, { x: s.x - 56, y: plan.corridor }] // round the counter
      const room = plan.rooms[s.place]
      const { door } = room
      const hall = room.h - 8
      const side = s.place === 'ceo' ? Math.round(s.x - s.room / 2) : s.side === 'far' || !s.last ? room.x + 22 : s.x
      const round = s.place === 'cafe' ? [] : [{ x: side, y: s.y }, { x: side, y: hall }]
      return [...round, { x: door.x, y: door.y }, { x: door.x, y: plan.corridor }]
    }
    const middle = a === b || (a.place === b.place && a.place !== 'desk') ? [] : [...out(a), ...out(b).reverse()]
    return [a, ...middle, b].map(({ x, y }) => ({ x, y })).filter((p, i, all) => i === 0 || p.x !== all[i - 1].x || p.y !== all[i - 1].y)
  }

  /**
   * A call's dotted line, from phone to phone through the gaps: up to the free strip over a row of heads, along it, and
   * from row to row between two desks. Calls keep a little apart, each in its own track.
   */
  function line(plan, a, b, n = 0) {
    const track = ((n % 3) - 1) * 3
    const top = plan.desks[0].y
    const strip = s => (s.row ?? (s.place === 'desk' ? s.y : top)) - 89 + track * 1.7
    const up = s => {
      const phone = { x: s.x - 22, y: s.y - 70 }
      if (s.place !== 'meeting') return [phone, { x: phone.x, y: strip(s) }]
      const wall = plan.rooms.meeting.x + 22 + track
      return [phone, { x: phone.x, y: s.y - 84 }, { x: wall, y: s.y - 84 }, { x: wall, y: strip(s) }]
    }
    const [low, high] = strip(a) > strip(b) ? [a, b] : [b, a]
    const between = strip(low) === strip(high) ? [] : [{ x: low.aisle + track, y: strip(low) }, { x: low.aisle + track, y: strip(high) }]
    const way = [...up(low), ...between, ...up(high).reverse()]
    return low === a ? way : way.reverse()
  }

  /** Straight pieces with round corners, as an SVG path. */
  function wire(way) {
    let d = `M${way[0].x} ${way[0].y}`
    for (let i = 1; i < way.length; i++) {
      const [p, q, r] = [way[i - 1], way[i], way[i + 1]]
      const toward = (from, to, by) => {
        const len = Math.hypot(to.x - from.x, to.y - from.y) || 1
        return { x: from.x + ((to.x - from.x) / len) * by, y: from.y + ((to.y - from.y) / len) * by }
      }
      if (!r) d += `L${q.x} ${q.y}`
      else {
        const by = Math.min(7, Math.hypot(q.x - p.x, q.y - p.y) / 2, Math.hypot(r.x - q.x, r.y - q.y) / 2)
        const [s, e] = [toward(q, p, by), toward(q, r, by)]
        d += `L${s.x} ${s.y}Q${q.x} ${q.y} ${e.x} ${e.y}`
      }
    }
    return d
  }

  /** What the drawn floor depends on: not on who sits where, so that nobody jumps. */
  const floorKey = (plan, hidden) => JSON.stringify([plan.width, plan.height, plan.rooms, plan.spots, plan.desks, hidden])

  /** How a figure gets from where it was to where it is: on foot when its place changed, at once when only the floor did. */
  function move(old, f, { resized, redrawn }) {
    if (resized) return 'put'
    if (old.place !== f.place || (f.place === 'desk' ? old.desk !== f.desk : old.seat !== f.seat)) return 'walk'
    return redrawn ? 'put' : 'stay'
  }

  /** Who comes in by the gate. Not those of the first picture, and not who waits for the others: the records of a long set are read a piece at a time. */
  const walksIn = (f, first) => !first && !f.waits

  /** Whom someone waits for: three names at most. */
  const waitWords = names => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1'))
  const lastJob = (last, now) => last && `Last job: ${last.label || 'unnamed'}, ${span(now - last.at)} ago`
  /** What an empty desk says of its owner. */
  const awayWords = ({ name, about, last }, now) => [`${name} is away and comes in for a job or a meeting`, lastJob(last, now), about].filter(Boolean).join('\n')

  // The size of this tab, in percent.
  const ZOOMS = [50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200]
  const zoomed = (level, by) => (by > 0 ? ZOOMS.find(z => z > level) ?? ZOOMS.at(-1) : ZOOMS.findLast(z => z < level) ?? ZOOMS[0])
  const NOTCH = 50 // a notch of a wheel is about 100, a pinch on a touchpad many small turns
  /** The wheel was turned: how many steps larger that is, and what is left of the turn for the next one. */
  function turned(rest, delta) {
    const sum = rest * delta < 0 ? delta : rest + delta
    return Math.abs(sum) < NOTCH ? [0, sum] : [sum < 0 ? 1 : -1, 0]
  }

  // A tool in words, and what is seen of it at the desk: one table, so that the picture and the list below it agree.
  const DOING = new Map(Object.entries({
    Bash: ['Running a command', 'run'], PowerShell: ['Running a command', 'run'], Monitor: ['Watching a command', 'run'], BashOutput: ['Watching a command', 'run'],
    Read: ['Reading a file', 'read'], Edit: ['Editing a file', 'edit'], Write: ['Writing a file', 'edit'], NotebookEdit: ['Editing a file', 'edit'],
    Grep: ['Searching the code', 'find'], Glob: ['Searching the code', 'find'], LS: ['Searching the code', 'find'], ToolSearch: ['Looking for a tool', 'find'],
    WebFetch: ['Reading the web', 'read'], WebSearch: ['Searching the web', 'find'], Agent: ['Handing out work'], Task: ['Handing out work'],
    SendMessage: ['Sending a message'], Skill: ['Reading a skill', 'read'], TodoWrite: ['Updating its list'],
  }))
  function doing({ tool, reporting }) {
    if (reporting || tool === 'SubagentHandback') return 'Handing back its report'
    if (!tool) return 'Thinking'
    return DOING.get(tool)?.[0] ?? `Using ${/^mcp__(.+?)__/.exec(tool)?.[1] ?? tool}`
  }
  /**
   * What someone is seen doing at their desk: run, edit, read, find, think, or use for any other tool. Nothing for whoever is not at work there.
   * In HR's room salaries pays and skills reads one.
   */
  function act({ key, place, state, tool, reporting }) {
    if (place === 'payroll' && state === 'working') return { hr: 'pay', 'hr-skills': 'read' }[key]
    if (place !== 'desk' || state !== 'working' || reporting) return undefined
    return tool ? (DOING.get(tool)?.[1] ?? 'use') : 'think'
  }
  /** By night, who sits in the dark: only the idle, and nobody in the cafeteria or the meeting room, which are lit as soon as one is in them. Whoever waits for you stands in the light. */
  function inTheDark({ place, state }) {
    return state === 'idle' && place !== 'cafe' && place !== 'meeting'
  }

  // The hour, how dark it is, and the sky at the top and at the bottom of a window. The same all year and everywhere: the page knows the
  // computer's clock, not where the computer stands.
  const SKY = [
    [0, 1, [9, 15, 40], [27, 38, 82]], [5.25, 1, [9, 15, 40], [27, 38, 82]], [6.5, 0.5, [84, 104, 168], [246, 170, 120]], [8, 0, [118, 182, 232], [217, 240, 255]],
    [16.75, 0, [118, 182, 232], [217, 240, 255]], [18.25, 0.5, [92, 80, 146], [244, 146, 84]], [19.5, 1, [9, 15, 40], [27, 38, 82]], [24, 1, [9, 15, 40], [27, 38, 82]],
  ]
  function daylight(hour) {
    const i = Math.max(1, SKY.findIndex(s => s[0] > hour))
    const [[from, d1, h1, l1], [to, d2, h2, l2]] = [SKY[i - 1], SKY[i]]
    const mix = (a, b) => a + ((b - a) * (hour - from)) / (to - from)
    const colour = (a, b) => `rgb(${a.map((v, k) => Math.round(mix(v, b[k]))).join(', ')})`
    return { dark: mix(d1, d2), high: colour(h1, h2), low: colour(l1, l2) }
  }

  function span(ms) {
    const min = Math.floor(ms / 60_000)
    if (min < 1) return 'under 1 min'
    if (min < 60) return `${min} min`
    if (min < 48 * 60) return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
    return `${Math.floor(min / 1440)} days`
  }

  /** The time to a reset as the status bar writes it: until() of format.js, which the page cannot load. A test holds the two together. */
  function until(ms) {
    const mins = Math.ceil(ms / 60_000)
    if (mins < 60) return `${mins}m`
    const hours = Math.floor(mins / 60)
    return hours < 24 ? `${hours}h${String(mins % 60).padStart(2, '0')}m` : `${Math.floor(hours / 24)}d${hours % 24}h`
  }

  /** One thing the manager knows without asking Claude. */
  function factWords({ kind, repo, who, needs, task, since }, now) {
    if (kind === 'waits') return `${repo}: “${who}” waits for ${needs === 'you' ? 'you' : `${needs} from you`}.`
    if (kind === 'lost') return `${repo}: ${who} did not finish ${task ? `“${task}”` : 'its job'}.`
    return `${repo}: ${who} has been silent for ${span(now - since)} and may be stuck.`
  }

  /** What stands in the manager's bubble: what is so now, or the last word while it still holds. */
  function saying({ say, word, facts }, now) {
    if (say === 'word') return { text: word.text, when: now - word.at < 60_000 ? 'just now' : `${span(now - word.at)} ago` }
    if (!facts.length) return { text: 'Nobody waits for you, and no agent is silent or failed.', when: 'now' }
    return { text: [...facts.slice(0, 2).map(f => factWords(f, now)), ...(facts.length > 2 ? [`And ${facts.length - 2} more.`] : [])].join(' '), when: 'now' }
  }

  /**
   * How wide the words of the bubble are to be, given how many lines they take at a width: as narrow as they get without another line where they fit
   * into `clear` in three lines, or else as narrow as three lines allow, up to `most`. Never narrower than `least`, the longest word, or that would be broken.
   */
  function fitting(lines, clear, most, least = 0) {
    const beside = clear > 0 && clear >= least && lines(clear) <= 3
    let high = beside ? clear : most
    const n = beside ? lines(high) : 3
    if (lines(high) > n) return high
    let low = Math.max(0, Math.min(least, high) - 1) // too narrow
    while (high - low > 1) {
      const mid = (low + high) >> 1
      if (lines(mid) > n) low = mid
      else high = mid
    }
    return high
  }

  /**
   * The wall board in the meeting room: the 5-hour and the weekly limit, each as a share of its bar with its number, and all of it
   * in words. A limit whose reset has passed since the reading is empty, as the status bar shows it. From 80% on the time to the reset stands
   * beside the number, as there; from 90% on the row is dark (`high`). The bars stay blue: red, green and amber mean a state in this picture.
   */
  function board(limits, now) {
    if (!limits) return { bars: [], words: 'No reading of your limits yet: the status bar gets one with Claude\'s next reply.' }
    const one = (key, label, name, w) => {
      if (!w) return { bar: { key, label, share: 0, text: '–', high: false }, words: `${name} not read.` }
      const left = Date.parse(w.resetsAt ?? '') - now
      const percent = left <= 0 ? 0 : Math.max(0, Math.round(Number(w.percent) || 0))
      return { bar: { key, label, share: Math.min(1, percent / 100), text: `${percent}%${percent >= 80 && left > 0 ? ` ↻${until(left)}` : ''}`, high: percent >= 90 }, words: `${name} ${percent}% used${left <= 0 ? ': it has reset since' : left > 0 ? `, resets in ${span(left)}` : ''}.` }
    }
    const rows = [one('five', '5h', '5-hour', limits.five), one('week', '7d', 'Weekly', limits.week)]
    const read = limits.at ? `, read ${now - limits.at < 60_000 ? 'just now' : `${span(now - limits.at)} ago`}` : ''
    return { bars: rows.map(r => r.bar), words: `Your limits${read}: ${rows.map(r => r.words).join(' ')}` }
  }

  /** The shelf in HR's room: a book for each skill the repository has of its own, twelve at most, and the number beside it. */
  function shelf(skills) {
    if (!skills) return { books: 0, text: '' }
    return { books: Math.min(SHELF, skills.count), text: `${skills.count || 'no'} ${skills.count === 1 ? 'skill' : 'skills'}` }
  }
  /** The same in words, with what the skills person goes by: the last one that changed, and the last one an open tab loaded today. */
  function skillWords(skills, now) {
    if (!skills) return ''
    const { count, changed, loaded } = skills
    const own = count ? `${count} of its own${changed ? `, ${count > 1 ? 'the last one ' : ''}changed ${span(now - changed.at)} ago (${changed.name})` : ''}` : 'none of its own (.claude/skills)'
    return `Skills: this repository has ${own}. ${loaded ? `Last loaded by an open tab today: ${loaded.name}, ${span(now - loaded.at)} ago.` : 'No open tab has loaded one today.'}`
  }

  /** The pile on a desk: a folder for each job its agent finished today, five at most; from the sixth on a number says how many. */
  function pile(n) {
    const jobs = Math.max(0, Math.floor(n) || 0)
    return { folders: Math.min(5, jobs), number: jobs > 5 ? String(jobs) : '' }
  }
  /** The same for the desk's tooltip. Jobs of a tab that was closed since are not among them. */
  const finished = n => (n > 0 ? `${n} ${n === 1 ? 'job' : 'jobs'} finished today, in the open tabs` : '')
  /** The piles in words, below the picture, in the order of the desks. */
  function doneWords({ plates, piles = [], done }) {
    if (!done?.total) return ''
    const each = plates.map((name, i) => [name, piles[i]]).filter(([name, n]) => name && n > 0).map(([name, n]) => `${name} ${n}`)
    if (done.others > 0) each.push(`other agents ${done.others}`)
    return `Finished today, in the open tabs: ${done.total} ${done.total === 1 ? 'job' : 'jobs'}. ${each.join(', ')}.`
  }

  /** The two lines about Claude under the picture: its last word, and what it cost. A limit of 0 means it is not asked. */
  function asked(m, now) {
    const last = m.word ? `Last word, ${saying({ ...m, say: 'word' }, now).when}: ${m.word.text}` : ''
    if (!m.limit) return { word: last, cost: 'Claude is not asked: switched off in the settings. The manager tells what is known without it.' }
    return {
      word: m.why ? `Claude could not be asked. ${m.why}` : last || 'No word yet: Claude is asked when something new happens while this tab is open.',
      cost: `Today: ${m.calls} of ${m.limit} questions to Claude (Haiku), ${m.tokens.toLocaleString('en-US')} tokens. It is told names, job titles, tools and times, not the work itself, so it can be wrong.`,
    }
  }

  if (typeof module !== 'undefined') module.exports = { ZOOMS, act, asked, awayWords, board, daylight, doing, doneWords, facing, factWords, finished, fitting, floorKey, inLine, inTheDark, layout, legAt, line, move, pile, route, saying, shelf, skillWords, span, spotOf, turned, waitWords, walksIn, wire, zoomed }
  if (typeof document === 'undefined') return

  // ---- drawing -----------------------------------------------------------

  const vscode = acquireVsCodeApi()
  const SPEED = 230 // pixels a second
  const JOY = 2000 // the owner: two seconds
  const BREW = 2600 // a cup of coffee at the machine
  const LINE = 15 // a line in the manager's bubble, as in office.css
  const STATES = { working: 'working', idle: 'idle', waiting: 'waiting for you' }
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const $ = id => document.getElementById(id)

  function add(node, attrs, children) {
    for (const [k, v] of Object.entries(attrs ?? {})) if (v !== undefined && v !== false) node.setAttribute(k, v)
    node.append(...children.filter(c => c !== undefined))
    return node
  }
  const el = (tag, attrs, ...children) => add(document.createElement(tag), attrs, children)
  const svg = (tag, attrs, ...children) => add(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs, children)

  const SKIN = ['#f6d3b3', '#e8b48a', '#c98d5f', '#9a6440', '#6d4429']
  const HAIR = ['#2b2320', '#5a3a22', '#8d5a2b', '#c9963f', '#7a7f87', '#8f3b2b']
  const CUTS = ['M11 11a9 9 0 0 1 18 0c-3-3-6-4-9-4s-6 1-9 4z', 'M10.5 14c-1-8 4-12 9.5-12s10.5 4 9.5 12c-1-4-3-6-5-7-4 2-9 2-11 1-2 1-3 3-3 6z', 'M10 18c-2-10 3-16 10-16s12 6 10 16h-3c1-5 0-8-2-10-4 1-8 1-10 0-2 2-3 5-2 10z', 'M12 7c1-4 5-6 9-5 4 0 7 3 7 7-5-1-11-1-16-2z']
  // No red, green or amber: those three mean something here.
  const SHIRTS = ['#4f7cc4', '#7a68c9', '#3f8fa8', '#8a7360', '#66758c', '#a86ba0', '#3d5a99', '#5c5470']
  const hash = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

  // Light comes from the upper left everywhere: one set of see-through shades, laid over plain colours.
  const stop = (offset, color, opacity) => svg('stop', { offset, 'stop-color': color, 'stop-opacity': opacity })
  const W = '#fff'
  const K = '#000'
  const shades = () =>
    svg('svg', { class: 'shades', width: 0, height: 0, 'aria-hidden': 'true' }, svg('defs', {},
      svg('linearGradient', { id: 'o-body', x1: 0, y1: 0, x2: 1, y2: 1 }, stop(0, W, 0.34), stop(0.42, W, 0), stop(1, K, 0.3)),
      svg('radialGradient', { id: 'o-ball', cx: 0.36, cy: 0.28, r: 0.8 }, stop(0, W, 0.42), stop(0.45, W, 0), stop(1, K, 0.24)),
      // Shadows are soft: no darker than a third in the middle, and thinning out towards the rim, so the rim is no line. Stops only: a blur would be paid for
      // with every step somebody takes.
      svg('radialGradient', { id: 'o-drop' }, stop(0, K, 0.34), stop(0.3, K, 0.27), stop(0.55, K, 0.15), stop(0.78, K, 0.05), stop(1, K, 0)),
      svg('linearGradient', { id: 'o-top', x1: 0, y1: 0, x2: 1, y2: 1 }, stop(0, W, 0.32), stop(0.6, W, 0.04), stop(1, K, 0.08)),
      svg('linearGradient', { id: 'o-front', x1: 0, y1: 0, x2: 0, y2: 1 }, stop(0, K, 0.12), stop(1, K, 0.42)),
      svg('linearGradient', { id: 'o-wall', x1: 0, y1: 0, x2: 0, y2: 1 }, stop(0, W, 0.2), stop(0.5, W, 0), stop(1, K, 0.24)),
      svg('linearGradient', { id: 'o-side', x1: 0, y1: 0, x2: 1, y2: 0 }, stop(0, W, 0.24), stop(1, K, 0.28)),
      svg('linearGradient', { id: 'o-metal', x1: 0, y1: 0, x2: 1, y2: 1 }, stop(0, W, 0.9), stop(0.5, W, 0.25), stop(1, K, 0.09)),
      svg('linearGradient', { id: 'o-sky', x1: 0, y1: 0, x2: 0, y2: 1 }, svg('stop', { offset: 0, class: 'high' }), svg('stop', { offset: 1, class: 'low' })),
      svg('radialGradient', { id: 'o-pool' }, stop(0, '#ffdf9e', 0.62), stop(0.55, '#ffcf80', 0.3), stop(1, '#ffc56b', 0)),
      svg('radialGradient', { id: 'o-glow' }, stop(0, '#e8f3ff', 0.34), stop(0.6, '#cfe4ff', 0.14), stop(1, '#cfe4ff', 0)),
      svg('linearGradient', { id: 'o-beam', x1: 0, y1: 0, x2: 0, y2: 1 }, stop(0, '#ffe7a8', 0.85), stop(1, '#ffdf9e', 0.1)),
      svg('linearGradient', { id: 'o-cast', x1: 0, y1: 0, x2: 0, y2: 1 }, stop(0, K, 0.26), stop(0.3, K, 0.13), stop(0.65, K, 0.04), stop(1, K, 0)),
      svg('linearGradient', { id: 'o-light', x1: 0, y1: 0, x2: 0.6, y2: 1 }, stop(0, W, 0.1), stop(0.5, W, 0), stop(1, K, 0.1)),
      svg('linearGradient', { id: 'o-glass', x1: 0, y1: 0, x2: 1, y2: 1 }, stop(0, '#d9f0ff', 0.95), stop(0.5, '#9ccbee', 0.9), stop(1, '#6f9fcb', 0.95)),
      svg('linearGradient', { id: 'o-cloud', x1: 0, y1: 0, x2: 0, y2: 1 }, stop(0, '#ffffff', 1), stop(1, '#cfdcec', 1)),
      svg('pattern', { id: 'o-planks', width: 330, height: 54, patternUnits: 'userSpaceOnUse' },
        // Three long boards, each a slightly different tone, with a few lines of grain.
        svg('path', { d: 'M0 0H330V18H0z', fill: W, 'fill-opacity': 0.03 }),
        svg('path', { d: 'M0 36H330V54H0z', fill: K, 'fill-opacity': 0.05 }),
        svg('path', { d: 'M0 .5H330M0 18.5H330M0 36.5H330M210.5 0V18M84.5 18V36M285.5 36V54', stroke: K, 'stroke-opacity': 0.13, fill: 'none' }),
        svg('path', { d: 'M12 7q60-4 150 0M226 12q50 3 96-1M96 28q80 4 170-1M8 44q90-4 200 2', stroke: K, 'stroke-opacity': 0.05, fill: 'none' })),
      svg('pattern', { id: 'o-tiles', width: 36, height: 36, patternUnits: 'userSpaceOnUse' },
        svg('path', { d: 'M0 0H18V18H0zM18 18H36V36H18z', fill: K, 'fill-opacity': 0.09 }),
        svg('path', { d: 'M0 .5H36M.5 0V36M0 18.5H36M18.5 0V36', stroke: W, 'stroke-opacity': 0.06, fill: 'none' })),
      svg('pattern', { id: 'o-carpet', width: 6, height: 6, patternUnits: 'userSpaceOnUse' },
        svg('path', { d: 'M0 3L3 0M3 6L6 3', stroke: W, 'stroke-opacity': 0.07, fill: 'none' }),
        svg('path', { d: 'M0 4.5L4.5 0', stroke: K, 'stroke-opacity': 0.09, fill: 'none' }))))
  /** A shape in its colour, and the same shape again as the light on it. */
  const lit = (shade, tag, attrs, paint) => [svg(tag, { ...attrs, ...paint }), svg(tag, { ...attrs, fill: `url(#${shade})` })]

  /** The back of a chair, seen from behind. */
  const backrest = (x, y) => [
    ...lit('o-body', 'rect', { x: x - 17, y, width: 34, height: 27, rx: 8 }, { class: 'chair' }),
    svg('path', { d: `M${x - 11} ${y + 5}h22`, stroke: W, 'stroke-opacity': 0.16, 'stroke-width': 2, 'stroke-linecap': 'round' }),
  ]
  /** Money without a currency: a note and a coin. */
  const note = (x, y) => [
    svg('rect', { x, y, width: 16, height: 9, rx: 1, fill: '#b9a7e0', stroke: '#5f4f8f', 'stroke-width': 0.8 }),
    svg('circle', { cx: x + 8, cy: y + 4.5, r: 2.3, fill: '#efe9fb', stroke: '#5f4f8f', 'stroke-width': 0.6 }),
    svg('path', { d: `M${x + 2} ${y + 4.5}h2M${x + 12} ${y + 4.5}h2`, stroke: '#5f4f8f', 'stroke-width': 0.8 }),
  ]
  const coin = (cls, cx, cy, r) => svg('g', { class: cls }, ...lit('o-ball', 'circle', { cx, cy, r }, { fill: '#f2c14e' }), svg('circle', { cx, cy, r: r * 0.62, fill: 'none', stroke: '#a9771a', 'stroke-width': 0.8 }))
  /** What flies up around someone who has just been paid. */
  const payday = () =>
    svg('svg', { class: 'payday', viewBox: '0 0 80 64', width: 80, height: 64, 'aria-hidden': 'true' },
      ...[0, 1, 2, 3, 4, 5].map(i => coin(`coin k${i}`, 40, 44, 4)),
      svg('g', { class: 'bill' }, svg('g', { transform: 'translate(8 5) scale(1.6)' }, ...note(12, 4))))

  const COVERS = ['#2f5f8f', '#6b4a8a', '#7a4a35', '#2f6f73']
  /** Seen over the screen while someone works at their desk: a book, a magnifying glass before the eye, or a hand at the chin. */
  function held(h, shirt, skin) {
    const fore = d => svg('path', { d, fill: 'none', stroke: shirt.fill, 'stroke-width': 5.6, 'stroke-linecap': 'round' })
    const cover = { fill: COVERS[(h >>> 7) % COVERS.length] }
    return [
      svg('g', { class: 'book' }, fore('M9 39L12 34'), fore('M39 39L36 34'),
        svg('path', { class: 'leaf', d: 'M24 24.6Q29 20.6 34.4 21.4V23L24 26z', fill: '#fff', stroke: '#0003', 'stroke-width': 0.4 }),
        svg('path', { d: 'M12.6 22.6Q19 21.8 24 24.4Q29 21.8 35.4 22.6V26H12.6z', fill: '#f7f4ec' }),
        ...lit('o-side', 'path', { d: 'M24 25.2Q19 22.8 11.8 23.8V35Q19 34.2 24 36.6z' }, cover), ...lit('o-body', 'path', { d: 'M24 25.2Q29 22.8 36.2 23.8V35Q29 34.2 24 36.6z' }, cover),
        svg('path', { d: 'M24 25.2v11.4', stroke: K, 'stroke-opacity': 0.35, 'stroke-width': 1.2 }), svg('path', { d: 'M27.6 27.8q3-.8 5.6-.6M27.6 30.2q2-.5 3.6-.5', fill: 'none', stroke: '#f7f4ec', 'stroke-opacity': 0.75, 'stroke-width': 0.9 }),
        ...[12.4, 35.6].flatMap(cx => lit('o-ball', 'circle', { cx, cy: 32.4, r: 2.5 }, skin))),
      svg('g', { class: 'lens' }, fore('M8.5 39L11.5 29.5'), svg('path', { d: 'M12.6 26.5L16 19.8', stroke: '#6b4630', 'stroke-width': 2.2, 'stroke-linecap': 'round' }), ...lit('o-ball', 'circle', { cx: 12.3, cy: 26.6, r: 2.8 }, skin),
        svg('circle', { cx: 19.8, cy: 15, r: 5.6, fill: '#e6f4ff', 'fill-opacity': 0.72 }), svg('ellipse', { cx: 20.2, cy: 15.3, rx: 2.3, ry: 2.9, class: 'eye' }), svg('circle', { cx: 21.2, cy: 14.1, r: 0.9, fill: W }),
        svg('circle', { cx: 19.8, cy: 15, r: 5.6, fill: 'none', stroke: '#48505c', 'stroke-width': 1.5 }), svg('path', { d: 'M16.2 13.2q.8-2 2.8-2.4', fill: 'none', stroke: W, 'stroke-width': 1, 'stroke-linecap': 'round' })),
      svg('g', { class: 'muse' }, fore('M8.5 39L16 28.5'), ...lit('o-ball', 'circle', { cx: 18.4, cy: 25, r: 2.9 }, skin)),
    ]
  }

  function person(f) {
    const h = hash(f.name)
    const shirt = { fill: SHIRTS[(h >>> 13) % SHIRTS.length] }
    const skin = { fill: SKIN[h % SKIN.length] }
    const hair = HAIR[(h >>> 9) % HAIR.length]
    const leg = (side, x) =>
      svg('g', { class: `leg ${side}` },
        ...lit('o-body', 'rect', { x, y: 41, width: 7.2, height: 16, rx: 3 }, { class: 'trousers' }),
        svg('path', { class: 'shoe', d: `M${x - 0.8} 58.5q0-3.5 3.6-3.5h1.2q3.8 0 3.8 3.5z` }))
    const arm = (side, x, ...held) =>
      svg('g', { class: `arm ${side}` },
        ...lit('o-body', 'rect', { x, y: 26, width: 6.8, height: 16.5, rx: 3.4 }, { ...shirt, class: 'sleeve' }),
        ...lit('o-ball', 'circle', { cx: x + 3.4, cy: 43, r: 3.1 }, skin),
        ...held)
    return svg('svg', { class: 'person', viewBox: '0 0 48 62', width: 48, height: 62, 'aria-hidden': 'true' },
      svg('ellipse', { cx: 24, cy: 58.5, rx: 18, ry: 5, fill: 'url(#o-drop)' }),
      leg('l', 16),
      leg('r', 24.8),
      arm('r', 34.2, f.key === 'hr' ? svg('g', { class: 'cash' }, ...note(30, 42)) : f.kind === 'manager' ? svg('g', { class: 'clipboard' },
        svg('rect', { x: 29.5, y: 38, width: 12.5, height: 16, rx: 1.2, fill: '#8a5a33' }), svg('rect', { x: 30.8, y: 40, width: 9.9, height: 12.8, fill: '#f6f7f9' }), svg('rect', { x: 33.3, y: 36.9, width: 5, height: 2.4, rx: 0.8, fill: '#c3c8cf' }),
        svg('path', { d: 'M32.4 43h6.6m-6.6 2.6h6.6m-6.6 2.6h4.4', stroke: '#8b97a8', 'stroke-width': 0.9 })) : svg('g', { class: 'handy' }, svg('rect', { x: 34.6, y: 41, width: 6, height: 9.5, rx: 1.3, fill: '#12161d' }), svg('rect', { x: 35.5, y: 42.2, width: 4.2, height: 6.6, rx: 0.5, fill: '#7fb4e6' }))),
      arm('l', 7),
      ...lit('o-body', 'path', { d: 'M12.5 31.5q0-7.5 7.5-7.5h8q7.5 0 7.5 7.5v10q0 4-4 4h-15q-4 0-4-4z' }, shirt),
      svg('rect', { x: 21, y: 20, width: 6, height: 6.5, rx: 2.5, ...skin }),
      svg('path', { d: 'M21 23.5q3 3 6 0v1.5q-3 2.5-6 0z', fill: K, 'fill-opacity': 0.22 }),
      svg('path', { class: 'collar', d: 'M20.2 24l3.8 4.5-4 1.8-2.2-5.4zM27.8 24l-3.8 4.5 4 1.8 2.2-5.4z' }),
      f.kind === 'tab' || f.kind === 'hr' || f.kind === 'manager' ? svg('path', { class: 'tie', d: 'M22.7 28h2.6l-.7 2.4 1.8 9-2.4 3-2.4-3 1.8-9z' }) : svg('path', { class: 'badge', d: 'M27.5 33h5v4h-5z' }),
      svg('circle', { cx: 13.6, cy: 15, r: 2.2, ...skin }),
      svg('circle', { cx: 34.4, cy: 15, r: 2.2, ...skin }),
      ...lit('o-ball', 'circle', { cx: 24, cy: 14, r: 10.5 }, skin),
      ...lit('o-top', 'path', { d: CUTS[(h >>> 5) % CUTS.length], transform: 'translate(.67 0) scale(1.1667)' }, { fill: hair }),
      svg('g', { class: 'calm' }, ...[20.2, 27.8].flatMap(cx => [
        svg('path', { d: `M${cx - 2} 12q2-1.4 4 0`, fill: 'none', stroke: hair, 'stroke-width': 0.9, 'stroke-linecap': 'round' }),
        svg('ellipse', { class: 'eye', cx, cy: 15.2, rx: 1.3, ry: 1.7 }),
        svg('circle', { cx: cx + 0.5, cy: 14.6, r: 0.5, fill: W }),
      ])),
      svg('path', { class: 'calm', d: 'M21.8 19.3q2.2 1.7 4.4 0', fill: 'none', stroke: '#5b2c1d', 'stroke-width': 1, 'stroke-linecap': 'round' }),
      svg('g', { class: 'glad' },
        svg('path', { d: 'M17.8 15.6q2.3-3.4 4.6 0M25.6 15.6q2.3-3.4 4.6 0', fill: 'none', stroke: '#1c1c1c', 'stroke-width': 1.4, 'stroke-linecap': 'round' }),
        svg('path', { d: 'M20 18h8q-.6 4.8-4 4.8t-4-4.8z', fill: '#7a2430' }), svg('path', { d: 'M20.8 18h6.4l-.4 1.4h-5.6z', fill: W })),
      ...held(h, shirt, skin),
      // In the cafeteria this arm takes the place of the left one: shoulder, elbow and hand, each turning in the one before.
      svg('g', { class: 'drink' }, svg('g', { class: 'upper' },
        svg('g', { class: 'fore' },
          svg('g', { class: 'cup' },
            svg('path', { class: 'steam', d: 'M14.4 39q-1.5-2 0-4t0-4M18.2 39q-1.5-2 0-4t0-4' }),
            svg('path', { d: 'M12.6 43.2h-1.8a2.5 2.5 0 0 0 0 5h1.8', fill: 'none', stroke: '#e9edf2', 'stroke-width': 1.5 }),
            svg('path', { d: 'M12.4 41h8v7a2.4 2.4 0 0 1-2.4 2.4h-3.2a2.4 2.4 0 0 1-2.4-2.4z', fill: '#f4f6f9', stroke: '#0005', 'stroke-width': 0.6 }),
            svg('ellipse', { cx: 16.4, cy: 41.2, rx: 4, ry: 1.2, fill: '#6b3f1f' })),
          ...lit('o-body', 'rect', { x: 7.5, y: 32, width: 5.8, height: 13, rx: 2.9 }, { ...shirt, class: 'sleeve' }),
          ...lit('o-ball', 'circle', { cx: 10.4, cy: 46, r: 2.9 }, skin)),
        ...lit('o-body', 'rect', { x: 7.1, y: 25, width: 6.6, height: 12, rx: 3.3 }, { ...shirt, class: 'sleeve' }))),
      // Seen from behind: walking up, at the coffee machine, and in a chair on the near side of the meeting table.
      svg('g', { class: 'nape' }, ...lit('o-body', 'path', { d: 'M12.5 31.5q0-7.5 7.5-7.5h8q7.5 0 7.5 7.5v10q0 4-4 4h-15q-4 0-4-4z' }, shirt), svg('path', { d: 'M24 27v17', stroke: K, 'stroke-opacity': 0.12 }), svg('rect', { x: 20.5, y: 20, width: 7, height: 6, rx: 2.5, ...skin }),
        ...lit('o-ball', 'path', { d: 'M13.1 14a10.9 10.9 0 0 1 21.8 0c0 5-1.8 8.5-4.3 9.5h-13.2c-2.5-1-4.3-4.5-4.3-9.5z' }, { fill: hair }), svg('g', { class: 'back-of-chair' }, ...backrest(24, 27))))
  }
  const cloud = () =>
    svg('svg', { class: 'cloud', viewBox: '0 0 48 38', width: 48, height: 38, 'aria-hidden': 'true' },
      svg('path', { d: 'M13 27a9 9 0 0 1-1.5-17.9A11 11 0 0 1 32 7.5a10 10 0 0 1 4 19.5z' }),
      svg('circle', { cx: 19, cy: 31, r: 2.5 }),
      svg('circle', { cx: 22, cy: 35.5, r: 1.4 }),
      ...[16, 24, 32].map((cx, i) => svg('circle', { class: `dot d${i}`, cx, cy: 17.5, r: 2.2 })))

  function plant(x, y) {
    const leaf = (dx, dy, lean) => lit('o-body', 'path', { d: `M${x} ${y - 14}q${dx - lean} ${dy * 0.35} ${dx} ${dy}q${lean - dx * 0.1} ${-dy * 0.6} ${-dx} ${-dy}z` }, { class: 'leafy' })
    return [
      svg('ellipse', { cx: x, cy: y, rx: 16, ry: 5, fill: 'url(#o-drop)' }),
      ...leaf(-17, -16, 6), ...leaf(17, -17, -6), ...leaf(-10, -29, 7), ...leaf(11, -30, -7), ...leaf(1, -36, 6),
      ...lit('o-side', 'path', { d: `M${x - 9} ${y - 15}h18l-2.5 15h-13z` }, { class: 'pot' }),
      ...lit('o-top', 'rect', { x: x - 10.5, y: y - 17, width: 21, height: 4.5, rx: 1.5 }, { class: 'pot' }),
    ]
  }

  const SPINES = ['#b5563f', '#d8a743', '#4f7cc4', '#5f8f6a', '#7a68c9', '#c9c3b4', '#3d5a99', '#a86ba0', '#8a7360', '#4f9aa8', '#c4775a', '#6f7f95']
  /** So many books side by side, the tallest `high`. */
  const books = (n, x, y, high) => Array.from({ length: n }, (_, i) => lit('o-side', 'rect', { x: x + i * 6.4, y: y + (i * 5) % 4, width: 5, height: high - (i * 5) % 4 }, { fill: SPINES[i % SPINES.length] })).flat()

  let pools = new Map() // where light can be on in the evening: a chair or a room -> its pool on the floor

  function furniture(plan, model) {
    const { ceo, cafe, meeting, work } = plan.rooms
    const { gate, height, width } = plan
    const parts = []
    const signs = [] // over the dark of the evening, or nobody could read them
    const put = (...nodes) => parts.push(...nodes.flat())
    const text = (cls, x, y, words, anchor) => signs.push(svg('text', { class: cls, x, y, 'text-anchor': anchor }, words))
    const TALL = 32 // the back wall
    const LOW = 20 // the front of the wall between the rooms and the desks

    const hr = plan.rooms.hr
    const floors = [[work, 'work', 'o-planks'], [ceo, 'ceo', 'o-carpet'], [cafe, 'cafe', 'o-tiles'], [meeting, 'meeting', 'o-carpet'], [hr, 'hr', 'o-carpet']]
    for (const [r, cls, pattern] of floors) {
      // The three rooms' floors go on under their glass wall: it is seen through.
      const box = { x: r.x, y: r.y, width: r.w, height: r.h + (r === ceo || r === cafe || r === meeting ? LOW : 0) }
      put(svg('rect', { ...box, class: `room ${cls}` }), svg('rect', { ...box, fill: `url(#${pattern})` }), svg('rect', { ...box, fill: 'url(#o-light)' }))
    }

    // The back wall, with what hangs on it.
    put(lit('o-wall', 'rect', { x: 0, y: 0, width, height: TALL }, { class: 'plaster' }), svg('rect', { class: 'skirting', x: 0, y: TALL - 3, width, height: 3 }), svg('rect', { x: 0, y: TALL, width, height: 12, fill: 'url(#o-cast)' }))
    text('sign', ceo.x + 14, 20, 'CEO')
    text('sign', cafe.x + 14, 20, 'Cafeteria')
    text('sign', meeting.x + 14, 20, 'Meeting room')
    if (ceo.w >= 170) {
      const x = ceo.x + ceo.w - 84
      put(lit('o-wall', 'rect', { x, y: 5, width: 72, height: 21, rx: 1 }, { class: 'wood' }), svg('rect', { x: x + 2.5, y: 7, width: 67, height: 16.5, fill: K, 'fill-opacity': 0.42 }), books(9, x + 5, 9.5, 14))
    }
    const { windows } = plan.wall
    windows.forEach((x, i) => {
      // The sky of this hour; the moon stands in one window only. By day its light falls on the floor.
      const stars = [[7, 5], [15, 13], [22, 4], [34, 9], [41, 15], [50, 6]].map(([dx, dy]) => svg('circle', { cx: x + ((dx + i * 17) % 54) + 1, cy: 5 + ((dy + i * 7) % 17) + 1.5, r: (dx + i) % 3 ? 0.6 : 0.95 }))
      const moon = i === windows.length - 2 || windows.length === 1 ? [svg('path', { d: `M${x + 45} 8.5a5.4 5.4 0 1 0 4.6 8.2a4.4 4.4 0 0 1-4.6-8.2z`, fill: '#fdf3cf' })] : []
      put(svg('rect', { class: 'frame', x: x - 2, y: 3, width: 60, height: 24, rx: 1.5 }), svg('rect', { x, y: 5, width: 56, height: 20, fill: 'url(#o-sky)' }), svg('g', { class: 'stars' }, ...stars, ...moon), svg('path', { class: 'bar', d: `M${x + 28} 5v20` }), svg('path', { class: 'shine', d: `M${x + 6} 25l12-20h6l-12 20zM${x + 36} 25l12-20h3l-12 20z` }),
        svg('path', { class: 'sun', d: `M${x + 4} 44h23l24 78h-23zM${x + 31} 44h23l24 78h-23z` }))
    })
    // The board with the limits: a bar and a number for the 5-hour and for the weekly one. Drawn empty: limitsBoard() fills it in, because the floor is
    // drawn again only when it changes shape. Over the dark of the evening, like the signs: it is there to be read.
    {
      const b = plan.wall.board
      const bar = (key, label, y) => svg('g', { class: `b-row ${key}` }, svg('rect', { class: 'b-band', x: b.x + 1, y: y - 1.5, width: b.w - 2, height: 9.2, rx: 1.5 }), svg('text', { class: 'chalk', x: b.x + 5, y: y + 6.6 }, label), svg('rect', { class: 'b-rail', x: b.x + 22, y, width: b.w - 56, height: 6, rx: 3 }),
        svg('rect', { class: 'b-used', x: b.x + 22, y, width: 0, height: 6, rx: 3 }), svg('text', { class: 'chalk b-num', x: b.x + b.w - 4, y: y + 6.6, 'text-anchor': 'end' }))
      signs.push(svg('g', { class: 'board' }, svg('title', {}), svg('rect', { class: 'frame', x: b.x - 2, y: b.y - 2, width: b.w + 4, height: b.h + 4, rx: 2 }), ...lit('o-top', 'rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 1 }, { fill: '#f3f5f8' }),
        svg('rect', { class: 'dusk', x: b.x, y: b.y, width: b.w, height: b.h, rx: 1 }), bar('five', '5h', b.y + 3), bar('week', '7d', b.y + 12), svg('text', { class: 'chalk b-none', x: b.x + b.w / 2, y: b.y + 14, 'text-anchor': 'middle' }, 'no reading yet')))
    }

    // The coffee counter: a block with its machine, cups and jug.
    const cx = cafe.x + cafe.w - COUNTER
    put(svg('ellipse', { cx: cx + 46, cy: 61, rx: 54, ry: 7, fill: 'url(#o-drop)' }),
      lit('o-front', 'rect', { x: cx, y: 38, width: 92, height: 22, rx: 1.5 }, { class: 'wood' }),
      svg('path', { d: `M${cx + 31} 41v16M${cx + 62} 41v16`, stroke: K, 'stroke-opacity': 0.35 }),
      lit('o-top', 'path', { d: `M${cx + 3} 31h86l5 8h-96z` }, { class: 'stone' }),
      lit('o-side', 'rect', { x: cx + 12, y: 11, width: 26, height: 24, rx: 2.5 }, { class: 'steel' }),
      svg('rect', { x: cx + 16, y: 22, width: 18, height: 11, rx: 1, fill: '#15181d' }), svg('path', { class: 'jug', d: `M${cx + 22} 27h6l-.8 6h-4.4z`, fill: '#8a5a33' }),
      svg('g', { class: 'pour' }, svg('path', { class: 'stream', d: `M${cx + 25} 22v7`, stroke: '#8a5a33', 'stroke-width': 1.8 }), svg('path', { d: `M${cx + 21.5} 27.5h7v3.6a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z`, fill: '#f4f6f9' }), svg('path', { class: 'steam', d: `M${cx + 20} 21q-2-3 0-6t0-6M${cx + 30} 21q-2-3 0-6t0-6` })),
      svg('circle', { class: 'ready', cx: cx + 18, cy: 16, r: 1.5 }), svg('path', { d: `M${cx + 23} 16h11`, stroke: '#dfe6ee', 'stroke-width': 1.5 }))
    for (const x of [48, 58, 68]) put(lit('o-side', 'path', { d: `M${cx + x} 27h7v5a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z` }, { fill: '#f4f6f9' }))

    plan.spots.cafe.forEach((s, i) => {
      const next = plan.spots.cafe[i + 1]
      if (i % cafe.cols % 2 || next?.y !== s.y) return
      const x = (s.x + next.x) / 2
      put(svg('ellipse', { cx: x, cy: s.y - 1, rx: 15, ry: 5, fill: 'url(#o-drop)' }), lit('o-side', 'path', { d: `M${x - 1.8} ${s.y - 20}h3.6v17l4 2.5h-11.6l4-2.5z` }, { class: 'steel' }),
        svg('ellipse', { class: 'edge', cx: x, cy: s.y - 19, rx: 15, ry: 5 }), lit('o-top', 'ellipse', { cx: x, cy: s.y - 21.5, rx: 15, ry: 5 }, { class: 'wood' }))
    })
    const free = (r, l, right) => !plan.spots.cafe.some(s => s.y > r.h - 70 && s.x + 40 > l && s.x - 40 < right)
    if (cafe.w >= 320 && free(cafe, cafe.x + cafe.w - 121, cafe.x + cafe.w)) {
      const [x, y] = [cafe.x + cafe.w - 118, cafe.h - 56]
      put(svg('ellipse', { cx: x + 52, cy: y + 41, rx: 60, ry: 7, fill: 'url(#o-drop)' }),
        lit('o-body', 'rect', { x: x + 4, y, width: 96, height: 32, rx: 7 }, { class: 'sofa' }),
        lit('o-top', 'rect', { x: x + 9, y: y + 17, width: 42, height: 13, rx: 4 }, { class: 'sofa' }), lit('o-top', 'rect', { x: x + 53, y: y + 17, width: 42, height: 13, rx: 4 }, { class: 'sofa' }),
        lit('o-front', 'rect', { x: x + 6, y: y + 28, width: 92, height: 10, rx: 3 }, { class: 'sofa' }),
        lit('o-body', 'rect', { x: x - 3, y: y + 10, width: 13, height: 29, rx: 5 }, { class: 'sofa' }), lit('o-body', 'rect', { x: x + 94, y: y + 10, width: 13, height: 29, rx: 5 }, { class: 'sofa' }))
    } else if (free(cafe, cafe.x + cafe.w - 44, cafe.x + cafe.w)) put(plant(cafe.x + cafe.w - 26, cafe.h - 10))

    // The meeting table: chairs behind, the table over them, papers between the places. Whoever sits in front covers their chair with the same one, drawn over them.
    {
      const t = plan.table
      const box = { x: t.x, y: t.y, width: t.w, height: t.h - 9, rx: 17 }
      put(svg('rect', { x: t.x - 11, y: t.y - 14, width: t.w + 22, height: t.h + 44, rx: 26, class: 'rug' }), svg('rect', { x: t.x - 7, y: t.y - 9, width: t.w + 14, height: t.h + 34, rx: 22, class: 'rug line' }))
      for (const s of plan.spots.meeting) if (s.side === 'far') put(lit('o-body', 'rect', { x: s.x - 17, y: s.y - 47, width: 34, height: 36, rx: 8 }, { class: 'chair' }))
      put(svg('rect', { ...box, x: t.x - 3, y: t.y + 14, width: t.w + 6, fill: K, 'fill-opacity': 0.2 }), svg('rect', { ...box, y: t.y + 9, class: 'edge' }), lit('o-top', 'rect', box, { class: 'wood' }),
        svg('rect', { x: t.x + 6, y: t.y + 6, width: t.w - 12, height: t.h - 21, rx: 12, fill: 'none', stroke: W, 'stroke-opacity': 0.13 }))
      for (let i = 1; i < t.cols; i++) {
        const [x, y] = [t.x + 26 + t.cell * (i - 0.5), t.y + 66]
        put(i % 2 ? [svg('path', { d: `M${x - 9} ${y + 1}l15-2 3 11-15 2z`, fill: '#f3f5f8', stroke: '#0003', 'stroke-width': 0.6 }), svg('path', { d: `M${x - 5} ${y + 4}l9-1.2m-8 4l9-1.2`, stroke: '#8b97a8', 'stroke-width': 0.8 })]
          : lit('o-side', 'path', { d: `M${x - 4} ${y}h8v7a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z` }, { fill: '#f4f6f9' }))
      }
    }

    for (const s of plan.spots.meeting) if (s.side === 'near') put(svg('g', { class: 'seat' }, svg('ellipse', { cx: s.x, cy: s.y + 1, rx: 20, ry: 5.5, fill: 'url(#o-drop)' }), svg('path', { class: 'pole', d: `M${s.x} ${s.y - 8}v10M${s.x - 9} ${s.y + 3}h18` }), ...backrest(s.x, s.y - 32)))

    // HR's own room in the corner: a back wall with its sign and the shelf for the skills, and glass towards the desks with a door in it. The shelf is
    // drawn empty, and skillShelf() fills it, because the floor is drawn again only when it changes shape.
    const door = height - 74
    put(lit('o-wall', 'rect', { x: hr.x, y: hr.y, width: hr.w, height: HR_WALL }, { class: 'plaster' }), svg('rect', { class: 'cap', x: hr.x, y: hr.y - 4, width: hr.w, height: 5 }), svg('rect', { class: 'skirting', x: hr.x, y: hr.y + HR_WALL - 3, width: hr.w, height: 3 }), svg('rect', { x: hr.x, y: hr.y + HR_WALL, width: hr.w, height: 9, fill: 'url(#o-cast)' }))
    text('sign', hr.x + 12, hr.y + 16, 'HR')
    const { shelf: b } = plan.wall
    put(svg('g', { class: 'shelf' }, svg('title', {}), ...lit('o-wall', 'rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 1 }, { class: 'wood' }), svg('rect', { x: b.x + 2, y: b.y + 2, width: b.w - 4, height: b.h - 4, fill: K, 'fill-opacity': 0.42 }), svg('g', { class: 'books' })))
    text('sign small skills-n', width - 14, hr.y + 15, '', 'end')
    put(svg('rect', { x: hr.x - 2, y: hr.y, width: 5, height: door - hr.y, fill: 'url(#o-glass)', 'fill-opacity': 0.7 }))
    for (const y of [hr.y - 5, door - 4]) put(lit('o-side', 'rect', { x: hr.x - 4, y, width: 9, height: 7, rx: 1 }, { class: 'wood' }))
    put(svg('path', { d: `M${hr.x} ${door + 3}l-13 9v42l13-9z`, fill: 'url(#o-glass)', 'fill-opacity': 0.75 }), svg('path', { class: 'doorframe', d: `M${hr.x} ${door + 3}l-13 9v42l13-9z` }))

    // Chairs: whoever sits down covers most of theirs.
    for (const s of [...plan.desks, ...plan.spots.ceo, ...plan.spots.payroll, ...(plan.spots.manager ?? [])]) {
      const cls = s.place === 'desk' || s.place === 'manager' ? 'chair' : 'chair fine'
      put(svg('ellipse', { cx: s.x, cy: s.y - 2, rx: 20, ry: 5.5, fill: 'url(#o-drop)' }), svg('rect', { class: 'pole-fill', x: s.x - 2, y: s.y - 16, width: 4, height: 12 }), lit('o-body', 'rect', { x: s.x - 17, y: s.y - 42, width: 34, height: 28, rx: 8 }, { class: cls }), lit('o-top', 'rect', { x: s.x - 15, y: s.y - 18, width: 30, height: 7, rx: 3.5 }, { class: cls }))
    }

    // The wall between the rooms and the desks, open at each door: glass in a light frame, as in HR's room, with the room's own floor seen through
    // it. Then the walls between the rooms, each ending in a post where it meets the glass.
    for (const r of [ceo, cafe, meeting]) {
      for (const [a, b] of [[r.x, r.door.x - 24], [r.door.x + 24, r.x + r.w]]) {
        const panes = Math.max(1, Math.round((b - a) / 62))
        const step = (b - a) / panes
        const shine = i => `M${a + step * (i + 0.22)} ${r.h + LOW}l9-${LOW}h5l-9 ${LOW}zm12 0l9-${LOW}h2l-9 ${LOW}z`
        put(svg('rect', { x: a, y: r.h + LOW, width: b - a, height: 8, fill: 'url(#o-cast)', opacity: 0.45 }), svg('rect', { class: 'pane', x: a, y: r.h, width: b - a, height: LOW, fill: 'url(#o-glass)' }),
          svg('path', { class: 'shine', d: Array.from({ length: panes }, (_, i) => shine(i)).join('') }), Array.from({ length: panes - 1 }, (_, i) => svg('rect', { class: 'frame', x: a + step * (i + 1) - 1, y: r.h, width: 2, height: LOW })),
          svg('rect', { class: 'frame', x: a, y: r.h - 2, width: b - a, height: 3 }), svg('rect', { class: 'frame', x: a, y: r.h + LOW - 2.5, width: b - a, height: 2.5 }))
      }
      for (const x of [r.door.x - 27, r.door.x + 23]) put(lit('o-side', 'rect', { x, y: r.h - 6, width: 4, height: LOW + 6 }, { class: 'wood' }))
    }
    for (const r of [cafe, meeting]) put(svg('rect', { x: r.x + 3, y: TALL, width: 9, height: r.h - TALL, fill: 'url(#o-side)', opacity: 0.5 }), lit('o-side', 'rect', { x: r.x - 3.5, y: 0, width: 7, height: r.h }, { class: 'cap' }),
      lit('o-side', 'rect', { x: r.x - 3.5, y: r.h - 2, width: 7, height: LOW + 2 }, { class: 'cap' }))
    text('sign', 14, work.y + LOW + 22, 'Work stations')

    // The outer wall and the gate: a glass door standing open, with its mat.
    for (const x of [0, width - 6]) put(lit('o-side', 'rect', { x, y: 0, width: 6, height }, { class: 'cap' }))
    for (const [a, b] of [[0, gate.x - 26], [gate.x + 26, width]]) put(lit('o-wall', 'rect', { x: a, y: height - 13, width: b - a, height: 13 }, { class: 'plaster' }), svg('rect', { class: 'cap', x: a, y: height - 17, width: b - a, height: 5 }))
    put(lit('o-top', 'rect', { x: gate.x - 20, y: height - 19, width: 40, height: 12, rx: 2 }, { class: 'mat' }),
      svg('path', { d: `M${gate.x + 27} ${height - 4}l-13-15v-44l13 9z`, fill: 'url(#o-glass)', 'fill-opacity': 0.75 }), svg('path', { class: 'doorframe', d: `M${gate.x + 27} ${height - 4}l-13-15v-44l13 9z` }))
    text('sign', gate.x + 40, height - 26, 'Gate')
    if (!plan.spots.manager) put(plant(width - 26, plan.corridor + 4))
    if (model.hidden > 0) text('more', cafe.x + cafe.w - 46, cafe.h - 10, `${model.hidden} more without a desk`, 'end')

    // Evening: the office lies in the dark, but for a light over everyone at work and in each room that is in use.
    put(svg('rect', { class: 'dark', width, height }))
    const pool = (key, cx, cy, rx, ry) => svg('ellipse', { class: key.includes(':') ? 'pool' : 'pool wide', 'data-for': key, cx, cy, rx, ry })
    const { table: t } = plan
    pools = new Map([
      ...plan.desks.map((s, i) => [`desk:${i}`, s.x, s.y + 4, Math.min(84, s.room * 0.62), 62]),
      ['ceo:0', plan.spots.ceo[0].x, plan.spots.ceo[0].y + 4, ceo.w * 0.5, 70],
      ...plan.spots.payroll.map((s, i) => [`payroll:${i}`, s.x, s.y, 62, 52]),
      ['cafe', cafe.x + cafe.w / 2, cafe.h * 0.52, cafe.w * 0.5, cafe.h * 0.44],
      ['meeting', t.x + t.w / 2, t.y + t.h / 2, t.w * 0.56, t.h * 1.15],
    ].map(([key, ...at]) => [key, pool(key, ...at)]))
    put([...pools.values()], signs)
    return svg('svg', { class: 'floor', width, height, 'aria-hidden': 'true' }, ...parts)
  }

  // No red, green or amber for a folder either.
  const FOLDERS = ['#6f9bd8', '#9a8bd6', '#7fb3e6', '#8fa0b8', '#b08ad0']
  /** The folders of the jobs finished today, the lowest first, each lying a little off the one below; over them the number, once there are more than five. */
  function folders(n) {
    const { folders: count, number } = pile(n)
    const off = [0, -1.2, 0.9, -0.5, 1.1]
    const one = i => {
      const [x, y] = [74.5 + off[i], 26.3 - i * 3.3]
      return svg('g', { class: 'folder' }, svg('rect', { x: x + 16, y: y + 0.6, width: 2, height: 2, fill: '#fbfbf7' }), ...lit('o-front', 'rect', { x, y, width: 17, height: 3.2, rx: 0.6 }, { fill: FOLDERS[i] }),
        svg('rect', { x: x + 2, y: y + 0.8, width: 5, height: 1.6, rx: 0.3, fill: '#fbfbf7', 'fill-opacity': 0.85 }),
        ...(i === count - 1 ? lit('o-top', 'path', { d: `M${x + 1.6} ${y - 2.6}h14l1.4 2.6h-17z` }, { fill: FOLDERS[i] }) : []))
    }
    return [
      ...(count ? [svg('ellipse', { cx: 83.5, cy: 29.8, rx: 11, ry: 1.7, fill: K, 'fill-opacity': 0.2 })] : []),
      ...Array.from({ length: count }, (_, i) => one(i)),
      ...(number ? [svg('rect', { class: 'tally', x: 75, y: -0.5, width: 17, height: 10, rx: 3 }), svg('text', { class: 'tally-n', x: 83.5, y: 7.2, 'text-anchor': 'middle' }, number)] : []),
    ]
  }

  // On the right half of a desk; the left one belongs to the second screen. Once there is a folder, the pile lies in its place.
  const THINGS = [
    () => [svg('path', { d: 'M77 18h7v5a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z', fill: '#f4f6f9', stroke: '#0003', 'stroke-width': 0.6 })],
    () => [svg('path', { d: 'M74 25l14-1 3 4-16 1z', fill: '#f3f5f8', stroke: '#0003', 'stroke-width': 0.6 }), svg('path', { d: 'M77 26l9-.6', stroke: '#8b97a8', 'stroke-width': 0.8 })],
    () => [...lit('o-body', 'path', { d: 'M80 19q-7-3-7-10 6 2 7 10 1-9 7-11 1 8-7 11z' }, { class: 'leafy' }), ...lit('o-side', 'path', { d: 'M76 18h8l-1 7h-6z' }, { class: 'pot' })],
    () => [svg('path', { d: 'M83 26V11l-6-5', fill: 'none', class: 'pole' }), svg('path', { class: 'beam', d: 'M69.5 9.5l-5 18h20l-7-14.5z', fill: 'url(#o-beam)' }), ...lit('o-body', 'path', { d: 'M78 3l-8 3 3 5 8-4z' }, { fill: '#d8a743' }), svg('ellipse', { cx: 83, cy: 26, rx: 5, ry: 1.5, class: 'pole-fill' })],
  ]

  /**
   * A small second screen, turned to us because the big one shows us its back. It lies closed until there is something to
   * see: green lines on black for a command, a page that fills up for an edit.
   */
  function laptop() {
    const lines = (cls, stroke) => {
      const row = (i, w) => `M1.4 ${1.7 + i * 2.6}h${w}`
      return svg('path', { class: cls, d: [13, 8, 15.5, 10, 13, 8, 15.5, 10, 13].map((w, i) => row(i, w)).join(''), stroke, 'stroke-width': 1.25 })
    }
    const glass = (cls, fill, ...what) => svg('svg', { class: `glass ${cls}`, x: 5.6, y: 9.6, width: 20.8, height: 13.6 }, svg('rect', { width: 20.8, height: 13.6, fill }), ...what)
    return svg('g', { class: 'laptop' },
      svg('ellipse', { cx: 16, cy: 28.6, rx: 15, ry: 1.8, fill: K, 'fill-opacity': 0.2 }),
      svg('g', { class: 'lid' },
        ...lit('o-metal', 'rect', { x: 4.2, y: 8.2, width: 23.6, height: 17.4, rx: 1.4 }, { class: 'silver' }), svg('rect', { x: 5, y: 9, width: 22, height: 14.8, rx: 0.8, fill: '#14181d' }),
        glass('term', '#07140c', lines('roll', '#4fe07c'), svg('rect', { y: 11.2, width: 20.8, height: 2.4, fill: '#07140c' }), svg('path', { class: 'caret', d: 'M1.4 12.3h3', stroke: '#a8ffc2', 'stroke-width': 1.4 })),
        glass('page', '#fdfdfb', lines('roll', '#8a98ad'), svg('rect', { y: 9, width: 20.8, height: 4.6, fill: '#fdfdfb' }), svg('path', { class: 'growing', d: 'M1.4 11h15', pathLength: 1, stroke: '#2f6fd0', 'stroke-width': 1.4 }))),
      ...lit('o-top', 'path', { d: 'M4.4 25.4h23.2l2.4 2.6H2z' }, { class: 'silver' }), svg('path', { class: 'silver low', d: 'M2 28h28v.9H2z' }))
  }

  const handset = () => svg('g', { class: 'handset' }, svg('path', { d: 'M67.5 29.6l1.4-6.2h5l.6 6.2z', fill: '#12161d' }), svg('path', { d: 'M68.7 28.6l1-4.3h3.4l.4 4.3z', fill: '#7fb4e6' }))
  const cashbox = () => [...note(9, 21), ...note(11, 18), coin('', 30, 26, 2.6), coin('', 34, 27, 2.6)]
  // HR's two desks, each with its plate on the front.
  const HR_DESKS = [['Salaries', cashbox], ['Skills', () => []]]
  function hrDesk(spot, i) {
    const [plate, things] = HR_DESKS[i]
    const node = desk(spot, 'boss hrdesk', things)
    node.querySelector('.label').textContent = plate
    return node
  }
  /** One desk, as its own layer: whoever sits behind it is covered by it, whoever passes in front is not. */
  function desk(spot, cls, things) {
    const node = el('div', { class: `desk ${cls}` },
      svg('svg', { viewBox: '0 0 96 54', width: 96, height: 54, 'aria-hidden': 'true' },
        svg('ellipse', { cx: 48, cy: 49.5, rx: 49, ry: 6, fill: 'url(#o-drop)' }),
        ...lit('o-front', 'rect', { x: 5, y: 34, width: 86, height: 15, rx: 1 }, { class: 'wood' }),
        ...lit('o-top', 'path', { d: 'M9 22h78l7 9H2z' }, { class: 'wood' }),
        svg('path', { class: 'edge', d: 'M2 31h92v3.5H2z' }),
        svg('ellipse', { class: 'glow', cx: 48, cy: 1, rx: 34, ry: 24, fill: 'url(#o-glow)' }),
        // The laptop, open towards whoever sits there: we see the back of its lid, one matte piece of silver, nearly white, with nothing on it.
        svg('g', { class: 'computer' },
          svg('ellipse', { cx: 48, cy: 28.4, rx: 20, ry: 2.2, fill: K, 'fill-opacity': 0.25 }),
          svg('path', { class: 'silver low', d: 'M31 25.8h34l2 3H29z' }),
          ...lit('o-metal', 'rect', { x: 31, y: 4.4, width: 34, height: 21.6, rx: 2 }, { class: 'silver' }),
          svg('rect', { class: 'rim', x: 31.3, y: 4.7, width: 33.4, height: 21, rx: 1.8 }),
          svg('rect', { class: 'hinge', x: 36, y: 25.3, width: 24, height: 1.6, rx: 0.8 })),
        ...(things === cashbox ? [] : [laptop()]), // the money lies there
        svg('g', { class: 'thing' }, ...things()),
        svg('g', { class: 'pile' }),
        handset()),
      el('span', { class: 'label' }))
    node.style.left = `${spot.x}px`
    node.style.top = `${spot.y - 22}px`
    node.style.width = `${Math.max(96, Math.floor(spot.room) - 8)}px`
    node.style.zIndex = Math.round(spot.y) + 1
    return node
  }

  /** The manager's counter: stone on steel and no screen, so that nobody takes it for a CEO's desk or an agent's. The name is the plate on its front. */
  function counter(spot) {
    const node = el('div', { class: 'counter' },
      svg('svg', { viewBox: '0 0 88 46', width: 88, height: 46, 'aria-hidden': 'true' },
        svg('ellipse', { cx: 44, cy: 41.5, rx: 45, ry: 5.5, fill: 'url(#o-drop)' }),
        ...lit('o-front', 'path', { d: 'M4 12h80v26a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z' }, { class: 'steel' }),
        svg('path', { d: 'M4 13h80v2.5H4z', fill: K, 'fill-opacity': 0.22 }),
        ...lit('o-top', 'path', { d: 'M7 3h74l6 7.5v2.5H1v-2.5z' }, { class: 'stone' }),
        // On it: the clipboard, a pen, and a bell.
        svg('path', { d: 'M12 4.6h17l-1.6 6H9.4z', fill: '#8a5a33' }), svg('path', { d: 'M13.6 5.4h13.6l-1.2 4.4H11.6z', fill: '#f6f7f9' }), svg('path', { d: 'M15 6.8h9.6m-10.2 1.6h7.4', stroke: '#8b97a8', 'stroke-width': 0.8 }), svg('path', { d: 'M32.5 10l5-4.6', stroke: '#2f5f8f', 'stroke-width': 1.3, 'stroke-linecap': 'round' }),
        svg('ellipse', { cx: 70, cy: 9.4, rx: 6.4, ry: 1.7, fill: '#59636f' }), ...lit('o-ball', 'path', { d: 'M64.8 8.8a5.2 5.2 0 0 1 10.4 0z' }, { fill: '#cdd2d9' }), svg('circle', { cx: 70, cy: 3.2, r: 1, fill: '#59636f' })),
      el('span', { class: 'label' }, 'Manager'))
    node.style.left = `${spot.x}px`
    node.style.top = `${spot.y - 23}px`
    node.style.zIndex = Math.round(spot.y) + 1
    return node
  }

  let model
  let plan
  let shape // what the furniture was last drawn for
  let deskNodes = []
  let seats = new Map() // place and chair -> the desk of a CEO or of HR
  const people = new Map() // key -> { node, spot, walk }

  const put = (p, spot) => {
    p.node.style.transform = `translate(${spot.x}px, ${spot.y}px)`
    p.node.style.zIndex = Math.round(spot.y)
  }

  /** Up: their back. Sideways: the face turned that way. Without a way they face us. */
  const turn = (p, way) => (way ? (p.node.dataset.way = way) : delete p.node.dataset.way)

  // Who is at the coffee machine or on the way there, in the order they set out.
  const queue = []
  const serve = (p, cup) => p.node.classList.toggle('served', cup)
  function fetchCoffee(p, from) {
    p.at = queue.push(p) - 1
    walk(p, route(plan, from, inLine(plan, p.at)), () => nextInLine(p))
  }
  /** Someone stands in line: they move up, or have their coffee made and take it to their place. */
  function nextInLine(p) {
    p.node.classList.add('queueing')
    turn(p, 'up')
    const [from, i] = [p.at, queue.indexOf(p)]
    if (from !== i) {
      p.at = i
      return walk(p, [inLine(plan, from), inLine(plan, i)], () => nextInLine(p))
    }
    if (i || p.brew) return
    p.node.classList.add('brewing')
    $('stage').classList.add('pouring')
    p.brew = setTimeout(() => {
      leaveLine(p)
      serve(p, true)
      walk(p, [inLine(plan, 0), p.spot])
    }, BREW)
  }
  function leaveLine(p) {
    const i = queue.indexOf(p)
    if (i < 0) return
    queue.splice(i, 1)
    clearTimeout(p.brew)
    if (p.brew) $('stage').classList.remove('pouring')
    p.brew = undefined
    p.node.classList.remove('queueing', 'brewing')
    turn(p)
    for (const q of queue) if (q.node.classList.contains('queueing') && !q.walk) nextInLine(q)
  }

  function walk(p, points, done) {
    const from = p.walk ? new DOMMatrixReadOnly(getComputedStyle(p.node).transform) : undefined
    p.walk?.cancel()
    p.walk = undefined
    if (from) points = [{ x: from.e, y: from.f }, ...points.slice(1)]
    const end = points[points.length - 1]
    put(p, end)
    if (still.matches || points.length < 2) return done?.()
    const far = [0]
    for (let i = 1; i < points.length; i++) far.push(far[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
    const all = far[far.length - 1]
    if (!all) return done?.()
    p.node.classList.add('walking')
    p.node.style.zIndex = 4000
    const duration = clamp((all / SPEED) * 1000, 400, 4500)
    const run = p.node.animate(points.map((q, i) => ({ transform: `translate(${q.x}px, ${q.y}px)`, offset: far[i] / all })), { duration })
    p.walk = run
    // Which way they look is asked of the walk itself, for every picture drawn. A timer for each corner came late whenever the computer was
    // busy, and then someone walked up with the face to us.
    const look = () => {
      if (p.walk !== run) return
      const i = legAt(far, ((run.currentTime ?? 0) / duration) * all)
      const way = facing(points[i - 1], points[i])
      if (p.node.dataset.way !== way) turn(p, way)
      requestAnimationFrame(look)
    }
    look()
    run.onfinish = () => {
      if (p.walk !== run) return
      p.walk = undefined
      turn(p)
      p.node.classList.remove('walking')
      p.node.style.zIndex = Math.round(end.y)
      if (done) return done()
      p.node.classList.remove('break')
      talks()
      stations()
      paid(p)
    }
  }

  /** Two seconds of joy for whoever HR has just called, once per finished job. */
  function paid(p) {
    if (!p.f?.paid) p.paid = undefined // the call is over: the next job is paid again
    if (p.walk || !p.f?.paid || p.paid === p.f.paid) return
    p.paid = p.f.paid
    p.node.classList.add('joy')
    clearTimeout(p.joy)
    p.joy = setTimeout(() => p.node.classList.remove('joy'), JOY)
  }

  /** A name in the meeting room is as wide as the empty chairs beside it allow. */
  function nameWidth(spot) {
    if (spot.place !== 'meeting') return Math.floor(spot.room) - 4
    const beside = model.figures.some(f => {
      const s = f.place === 'meeting' && spotOf(plan, f)
      return s && s !== spot && s.y === spot.y && Math.abs(s.x - spot.x) < spot.room * 1.5
    })
    return Math.floor(beside ? spot.room : Math.min(2 * spot.room, 2 * (plan.width - 8 - spot.x))) - 4
  }

  function leave(key, p) {
    people.delete(key)
    leaveLine(p)
    serve(p, false)
    p.node.classList.remove('talking')
    p.node.classList.add('break')
    walk(p, [...route(plan, p.spot, plan.gate), plan.outside], () => p.node.remove())
  }

  function tip(f, now) {
    if (f.key === 'hr') return 'Salaries: calls every agent after a finished job and pays it. For show: not one of the agents.'
    if (f.key === 'hr-skills') return `${skillWords(model.skills, now) || 'Skills'}\nReads what the files say and changes nothing. Not one of the agents.`
    if (f.kind === 'manager') return `Office manager: watches the tabs and agents of every repository and tells you what needs attention. Gives no orders, and is in no count.\n${saying(model.manager, now).text}`
    if (f.paid) return `${f.name}, called by HR and paid for: ${f.task}`
    if (f.back) return `${f.name}, looking back with the team on the jobs that are over\n${f.task ?? ''}`.trim()
    if (f.kind === 'tab') return [`${f.name}: ${f.tabs.length === 1 ? 'the Claude Code tab' : `all ${f.tabs.length} Claude Code tabs`} of this repository`, ...f.tabs.map(t => `${t.task || 'a tab'}: ${t.waits && t.waits !== 'you' ? `waiting for ${t.waits} from you` : STATES[t.state]}`)].join('\n')
    if (f.state === 'working') return `${f.name}, at work for ${span(now - f.startedAt)}\n${f.task}\n${doing(f)}`
    if (!f.waits) return `${f.name}, done, waits for the call from HR\n${f.task}`
    return [`${f.name}, done, waits for ${waitWords(f.waits)}: their jobs were given together, and then all look back on them`, lastJob(f.last, now), f.about].filter(Boolean).join('\n')
  }

  /** What is seen at each desk and which lights are on. Nothing starts before its owner has sat down. */
  function stations() {
    const there = new Map(model.figures.filter(f => !people.get(f.key)?.walk).map(f => [f.place === 'desk' ? `desk:${f.desk}` : `${f.place}:${f.seat}`, f]))
    const set = (key, node) => {
      const f = there.get(key)
      node.classList.toggle('on', f?.state === 'working')
      pools.get(key).classList.toggle('on', !!f && !inTheDark(f))
      node.dataset.act = (f && act(f)) ?? ''
    }
    deskNodes.forEach((node, i) => set(`desk:${i}`, node))
    for (const [key, node] of seats) if (pools.has(key)) set(key, node)
    for (const room of ['cafe', 'meeting']) pools.get(room).classList.toggle('on', [...there.values()].some(f => f.place === room))
  }

  /** The light of this hour, by the computer's clock. */
  function light() {
    const now = new Date()
    const { dark, high, low } = daylight(now.getHours() + now.getMinutes() / 60)
    for (const [k, v] of Object.entries({ dark: dark.toFixed(3), high, low })) document.body.style.setProperty(`--${k}`, v)
    document.body.classList.toggle('evening', dark > 0)
  }

  /** Who talks to whom: clouds over both; a phone each when they are not in one room; for a numbered call, its line. */
  function talks() {
    const link = $('links')
    const busy = new Set()
    const phones = new Map() // figure -> the number on its phone, or none in a call with the CEO
    const bosses = new Map() // figure -> the CEO it is on the phone with
    link.replaceChildren()
    for (const t of model.talks) {
      const [a, b] = [people.get(t.a), people.get(t.b)]
      if (!a || !b || a.walk || b.walk) continue
      busy.add(t.a).add(t.b)
      if (t.boss) {
        for (const k of [t.a, t.b]) phones.set(k, phones.get(k))
        bosses.set(a.f.kind === 'tab' ? t.b : t.a, t.boss)
      }
      if (!t.call) continue
      phones.set(t.a, t.call).set(t.b, t.call)
      const d = wire(line(plan, a.spot, b.spot, t.call))
      link.append(...['under', 'link'].map(cls => svg('path', { class: `${cls} c${t.call % 4}`, d })))
    }
    for (const [key, p] of people) {
      const n = phones.get(key)
      p.node.classList.toggle('talking', busy.has(key))
      p.node.classList.toggle('calling', phones.has(key))
      const [phone, boss] = [p.node.querySelector('.phone'), p.node.querySelector('.tag')]
      phone.textContent = n ?? ''
      phone.className = `phone c${(n ?? 0) % 4}${n ? ' numbered' : ''}`
      boss.textContent = bosses.get(key) ?? ''
      const at = p.f.place === 'desk' ? deskNodes[p.f.desk] : seats.get(`${p.f.place}:${p.f.seat}`)
      if (at) at.classList.toggle('up', phones.has(key))
    }
  }

  function draw() {
    const first = !plan
    const next = layout(model, $('stage').parentElement.clientWidth)
    const now = floorKey(next, model.hidden)
    const redrawn = shape !== now
    const resized = !first && plan.width !== next.width
    plan = next
    const stage = $('stage')
    if (redrawn) {
      shape = now
      if (!document.querySelector('.shades')) document.body.prepend(shades())
      light()
      stage.style.width = `${plan.width}px`
      stage.style.height = `${plan.height}px`
      add($('links'), { width: plan.width, height: plan.height }, [])
      stage.querySelector('.floor')?.remove()
      stage.prepend(furniture(plan, model))
      for (const d of stage.querySelectorAll('.desk, .counter')) d.remove()
      deskNodes = plan.desks.map((s, i) => stage.appendChild(desk(s, '', THINGS[(hash(model.plates[i] || `${s.x}:${s.y}`) >>> 3) % THINGS.length])))
      seats = new Map([...plan.spots.ceo.map((s, i) => [`ceo:${i}`, desk(s, 'boss', THINGS[3])]), ...plan.spots.payroll.map((s, i) => [`payroll:${i}`, hrDesk(s, i)])])
      stage.append(...seats.values(), ...(plan.spots.manager ?? []).map(counter))
    }

    const seen = new Set()
    for (const f of model.figures) {
      seen.add(f.key)
      const spot = spotOf(plan, f)
      let p = people.get(f.key)
      if (!p) {
        p = { node: el('div', { class: 'fig' }, el('div', { class: 'who' }, person(f), el('span', { class: 'lit' }), el('span', { class: 'mark' }, '!'), el('span', { class: 'phone' }), el('span', { class: 'tag' }), cloud(), payday()), el('span', { class: 'name' })), spot }
        p.node.style.setProperty('--late', `${-(hash(f.key) % 80) / 10}s`) // nobody drinks in step with the next one
        people.set(f.key, p)
        stage.append(p.node)
        serve(p, f.place === 'cafe')
        if (walksIn(f, first)) {
          walk(p, [plan.outside, ...route(plan, plan.gate, spot)])
          // Several come at once, and their names would lay over each other, as on the way out: no name on the way.
          p.node.classList.toggle('break', !!p.walk)
        } else put(p, spot)
      } else {
        const how = move(p.f, f, { resized, redrawn })
        // Its old spot is looked up again: the floor may have been redrawn around it.
        const from = queue.includes(p) ? inLine(plan, p.at) : spotOf(plan, p.f)
        if (how !== 'stay') {
          leaveLine(p)
          serve(p, f.place === 'cafe' && (how === 'put' || p.f.place === 'cafe' || still.matches))
        }
        if (how === 'walk' && f.place === 'cafe' && p.f.place !== 'cafe' && !still.matches) fetchCoffee(p, from)
        else if (how === 'walk') walk(p, route(plan, from, spot))
        else if (how === 'put' && p.walk && !resized) walk(p, [p.spot, spot])
        else if (how === 'put') {
          p.walk?.cancel()
          p.walk = undefined
          p.node.classList.remove('walking')
          turn(p)
          put(p, spot)
        }
        // On the way to the coffee machine and back to the desk nobody shows a name: they lay over each other. The desk keeps it.
        const forCoffee = how === 'walk' ? f.place === 'cafe' || (p.f.place === 'cafe' && f.place === 'desk') : p.node.classList.contains('break')
        if (how !== 'stay') p.node.classList.toggle('break', !!p.walk && forCoffee)
      }
      p.spot = spot
      p.f = f
      // The CEO stands for all tabs: one can wait while another works, and then the dot is green beside the sign.
      const lit = f.state === 'working' || f.tabs?.some(t => t.state === 'working')
      Object.assign(p.node.dataset, { state: f.state, lit: lit ? 'on' : 'off', shade: inTheDark(f) ? 'dark' : '', place: f.place, kind: f.kind, side: spot.side ?? '', act: act(f) ?? '' })
      const name = p.node.querySelector('.name')
      name.textContent = f.name
      name.style.maxWidth = `${nameWidth(spot)}px`
      paid(p)
      p.node.title = tip(f, Date.now())
    }
    for (const [key, p] of [...people]) if (!seen.has(key)) leave(key, p)

    const at = new Map(model.figures.filter(f => f.place === 'desk').map(f => [f.desk, f]))
    deskNodes.forEach((node, i) => {
      const label = node.querySelector('.label')
      label.textContent = at.get(i)?.name ?? model.plates[i]
      // The pile is laid again only when its number changes: the desks are built once for a floor.
      const n = model.piles?.[i] ?? 0
      if (node.dataset.pile !== String(n)) {
        node.dataset.pile = n
        node.querySelector('.pile').replaceChildren(...folders(n))
      }
      node.title = [at.has(i) ? tip(at.get(i), Date.now()) : model.away[i] ? awayWords(model.away[i], Date.now()) : model.plates[i] ? `${model.plates[i]}'s desk` : 'A free desk', finished(n)].filter(Boolean).join('\n')
    })
    talks()
    stations()
    words()
  }

  /** The limits: on the wall board, in its tooltip and in words below the picture. */
  function limitsBoard() {
    const { bars, words } = board(model.limits, Date.now())
    $('limits').textContent = words
    const g = document.querySelector('.floor .board')
    if (!g) return
    g.querySelector('title').textContent = words
    g.classList.toggle('blank', !bars.length)
    const rows = bars.map(b => ({ ...b, row: g.querySelector(`.b-row.${b.key}`) }))
    for (const { row, text, high } of rows) {
      row.classList.toggle('high', high)
      row.querySelector('.b-num').textContent = text
    }
    // Both bars give way to the longer of the two numbers: they are read against each other, so they are equally long.
    const { w } = plan.wall.board
    const rail = Math.round(Math.min(w - 56, w - 31 - Math.max(0, ...rows.map(r => r.row.querySelector('.b-num').getComputedTextLength()))))
    for (const { row, share } of rows) {
      row.querySelector('.b-rail').setAttribute('width', rail)
      row.querySelector('.b-used').setAttribute('width', share ? Math.max(3, share * rail).toFixed(1) : 0)
    }
  }

  /** The skills of the repository: on the shelf in HR's room, in its tooltip and in words below the picture. */
  function skillShelf() {
    const words = skillWords(model.skills, Date.now())
    $('skills').textContent = words
    $('skills').hidden = !words
    const g = document.querySelector('.floor .shelf')
    if (!g) return
    g.querySelector('title').textContent = words
    const { books: n, text } = shelf(model.skills)
    document.querySelector('.floor .skills-n').textContent = text
    if (g.dataset.books === String(n)) return
    g.dataset.books = n
    const { x, y } = plan.wall.shelf
    g.querySelector('.books').replaceChildren(...books(n, x + 3.4, y + 3.5, 12.5))
  }

  /** The manager: the bubble in the picture, and below it all it knows, its last word and what that cost. */
  function boss() {
    const m = model.manager
    let bubble = document.querySelector('.say')
    $('manager').hidden = !m
    if (!m) return bubble?.remove()
    const { bubble: box } = plan.spots.manager[0]
    bubble ??= $('stage').appendChild(el('div', { class: 'say', 'aria-hidden': 'true' }, el('span', { class: 'words' }), el('span', { class: 'when' })))
    const now = Date.now()
    const { text, when } = saying(m, now)
    Object.assign(bubble.style, { right: `${plan.width - box.x - box.w}px`, top: `${box.y}px`, maxWidth: `${box.w}px`, maxHeight: `${box.h}px` })
    bubble.classList.toggle('urgent', m.facts.length > 0)
    const words = bubble.querySelector('.words')
    words.textContent = text
    // The page itself is asked how the words break, once for each text and size.
    const fits = JSON.stringify([text, box])
    if (bubble.dataset.fits !== fits) {
      bubble.dataset.fits = fits
      const lines = w => {
        words.style.width = `${w}px`
        return Math.round(words.scrollHeight / LINE)
      }
      const edge = bubble.offsetWidth - bubble.clientWidth + 20 // the frame and the space to its left and right
      Object.assign(words.style, { overflowWrap: 'normal', width: 'min-content' })
      const least = words.offsetWidth + 1 // a part of a pixel is cut off there
      words.style.overflowWrap = ''
      words.style.width = `${fitting(lines, box.clear - edge, box.w - edge, least)}px`
    }
    bubble.querySelector('.when').textContent = m.calling ? 'asking Claude…' : when
    bubble.title = text
    $('facts').replaceChildren(...m.facts.map(f => el('li', {}, factWords(f, now))))
    const { word, cost } = asked(m, now)
    $('word').textContent = word
    $('word').hidden = !word
    $('cost').textContent = cost
  }

  /** Everything the picture says, in words: the counts, and who is doing what. */
  function words() {
    const { counts, repos, repo } = model
    const pill = (state, text) => el('span', { class: `count ${state}` }, el('i', {}), text)
    $('counts').replaceChildren(
      pill('working', `${counts.working} working`),
      ...(counts.idle ? [pill('idle', `${counts.idle} waiting their turn`)] : []),
      ...(counts.meeting ? [pill('meeting', `${counts.meeting} in the meeting`)] : []),
      pill('away', `${counts.away} away`),
      ...(counts.waiting ? [pill('waiting', `Waiting for you: ${model.figures.flatMap(f => f.tabs ?? []).filter(t => t.state === 'waiting').map(t => `${t.task || 'a tab'}${t.waits === 'you' ? '' : ` (needs ${t.waits})`}`).join(', ')}`)] : []))
    const pick = $('repo')
    const options = JSON.stringify([repos, repo?.key])
    if (pick.dataset.now !== options) {
      pick.dataset.now = options
      pick.replaceChildren(...repos.map(r => el('option', { value: r.key }, `${r.label}${r.tabs ? ` (${r.tabs === 1 ? '1 tab' : `${r.tabs} tabs`} open)` : ''}`)))
      pick.value = repo?.key ?? ''
    }
    $('note').textContent = model.note ?? ''
    $('note').hidden = !model.note
    $('stage').setAttribute('aria-label', `Office of ${repo?.label ?? 'no repository'}: ${counts.working} agents working, ${counts.idle} waiting their turn, ${counts.meeting} in the meeting, ${counts.away} away, ${counts.waiting} tabs waiting for you. The table below lists who is at work.`)
    boss()
    limitsBoard()
    skillShelf()
    $('done').textContent = doneWords(model)
    $('done').hidden = !$('done').textContent
    review()
    const rows = [...model.working].sort((a, b) => a.startedAt - b.startedAt)
    $('jobs').hidden = !rows.length
    $('rows').replaceChildren(
      ...rows.map(w => el('tr', {}, el('td', {}, w.who), el('td', {}, w.task), el('td', {}, doing(w)), el('td', { class: 'num' }, span(Date.now() - w.startedAt)))))
  }

  const NOT_ASKED = { old: 'Claude was not asked for gaps in this set: it is only asked while this tab is open, within 15 minutes of the end.', off: 'Claude is not asked for gaps: switched off in the settings.', limit: 'Claude was not asked for gaps: today\'s limit is reached.', soon: 'Claude is asked for gaps in a few minutes: at most one question every five minutes.', thinking: 'Looking for gaps…' }
  /** The last set of jobs that is over: what did not finish is a fact, the rest is what Claude made of the reports. */
  function review() {
    const r = model.review
    $('review').hidden = !r
    if (!r) return
    const found = r.found ?? {}
    const names = r.gaps.slice(0, 5).map(g => `${g.name} (${g.task})`).join(', ')
    $('set').textContent = `The last set of ${r.jobs} jobs ended ${span(Date.now() - r.at)} ago. ${r.done === r.jobs ? 'All of them finished.' : `${r.done} finished. Not finished: ${names}${r.gaps.length > 5 ? ` and ${r.gaps.length - 5} more` : ''}.`}`
    const said = found.state === 'done' ? (found.gaps.length ? found.gaps : ['Claude sees no gaps in the reports.']) : found.state === 'failed' ? [`Claude could not be asked for gaps. ${found.why}`] : NOT_ASKED[found.state] ? [NOT_ASKED[found.state]] : []
    $('gaps').replaceChildren(...said.map(t => el('li', {}, t)))
    $('gaps').classList.toggle('found', found.state === 'done' && found.gaps.length > 0)
    $('spent').textContent = `${found.state === 'done' ? 'Claude (Haiku) read what was asked and what was reported, not the work itself, so it can be wrong. ' : ''}${found.limit ? `Today: ${found.calls} of ${found.limit} questions, ${(found.tokens ?? 0).toLocaleString('en-US')} tokens.` : ''}`
  }

  // The size of this tab alone: the editor's own zoom takes every tab with it. The top row stays as it is, so the buttons do not run away from the mouse.
  let zoom = 100
  function resize(level) {
    zoom = level
    $('sheet').style.zoom = level / 100
    $('size').textContent = `${level}%`
    $('smaller').disabled = level <= ZOOMS[0]
    $('larger').disabled = level >= ZOOMS.at(-1)
    if (model) draw() // the floor is laid out again for the room there is now
  }
  function change(level) {
    if (level === zoom) return
    resize(level)
    vscode.postMessage({ type: 'zoom', level })
  }
  $('smaller').addEventListener('click', () => change(zoomed(zoom, -1)))
  $('larger').addEventListener('click', () => change(zoomed(zoom, 1)))
  $('size').addEventListener('click', () => change(100))
  let rest = 0
  addEventListener('wheel', e => {
    if (!e.ctrlKey) return
    e.preventDefault()
    const [by, left] = turned(rest, e.deltaY)
    rest = left
    if (!by) return
    // What lies under the mouse stays near it. Measured from outside the sheet: what is inside is told in its own pixels by some editors (Antigravity) and in the
    // screen's by others.
    const where = () => {
      const top = document.querySelector('.top').getBoundingClientRect().bottom
      return [top, document.querySelector('main').getBoundingClientRect().bottom - top]
    }
    const [top, height] = where()
    change(zoomed(zoom, by))
    const [now, high] = where()
    scrollBy(0, now + ((e.clientY - top) / height) * high - e.clientY)
  }, { passive: false })

  addEventListener('message', ({ data }) => {
    if (data?.type === 'zoom') resize(data.level)
    if (data?.type === 'office') {
      if (model && model.repo?.key !== data.model.repo?.key) {
        for (const p of people.values()) {
          clearTimeout(p.brew)
          p.node.remove()
        }
        queue.length = 0
        $('stage').classList.remove('pouring')
        people.clear()
        plan = shape = undefined
      }
      model = data.model
      draw()
    }
    if (data?.type) {
      const fault = data.type === 'error' ? `The last look failed, so this may be old: ${data.message}` : model?.warn
      $('fault').hidden = !fault
      $('fault').textContent = fault ?? ''
    }
  })
  $('repo').addEventListener('change', e => vscode.postMessage({ type: 'repo', key: e.target.value }))
  new ResizeObserver(() => model && layout(model, $('stage').parentElement.clientWidth).width !== plan.width && draw()).observe($('stage').parentElement)
  setInterval(() => {
    light()
    if (model) words()
  }, 20_000)
  vscode.postMessage({ type: 'ready' })
})()
