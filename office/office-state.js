// The state of every office with an open Claude tab, in a few plain lines: what the office manager judges by, in the Office tab
// (manager.js) and as an agent. Reads only; costs no tokens itself. By hand: node office/office-state.js
// With `here` it tells of the repository it is started in alone: for a CEO who asks the manager why a job is late.
'use strict'
const { OfficeReader } = require('./sources.js')
const { WAITS } = require('./model.js')

const ago = (at, now) => {
  const min = Math.floor((now - at) / 60_000)
  return min < 1 ? 'under 1 min ago' : `${min} min ago`
}
const quote = s => JSON.stringify(String(s ?? '').replace(/\s+/g, ' ').slice(0, 80)) // names and jobs are data
const STATES = { busy: 'working', idle: 'idle' }

/** One repository of them, or none: never another one instead. */
const only = (offices, key) => offices.filter(o => o.key === key)

/** `offices` is what OfficeReader.everyone() gives. */
function describe(offices, now, where = 'anywhere') {
  const lines = []
  for (const { label, tabs, runs } of offices) {
    const working = runs.filter(r => r.state === 'working')
    lines.push(`REPOSITORY ${quote(label)}: ${working.length} agent${working.length === 1 ? '' : 's'} working`)
    for (const t of tabs) {
      const needs = WAITS[t.waitingFor]
      lines.push(`  tab ${t.status === 'waiting' ? `WAITS FOR THE OWNER${needs ? ` (${needs})` : ''}` : STATES[t.status]}${t.title ? `, title ${quote(t.title)}` : ''}`)
    }
    for (const r of working) lines.push(`  agent ${quote(r.type)} on ${quote(r.label)}: started ${ago(r.startedAt, now)}, last sign of life ${ago(r.wroteAt, now)}${r.inside ? `, inside the tool ${quote(r.inside)} since then` : ''}`)
    for (const r of runs) if (r.lost) lines.push(`  agent ${quote(r.type)} on ${quote(r.label)}: DID NOT FINISH, last sign of life ${ago(r.wroteAt, now)}`)
  }
  return lines.join('\n') || `No Claude tab is open ${where}.`
}

if (require.main === module) {
  const reader = new OfficeReader()
  const all = reader.everyone()
  console.log(process.argv[2] === 'here' ? describe(only(all, reader.key(process.cwd())), Date.now(), 'in this repository') : describe(all, Date.now()))
}

module.exports = { describe, only }
