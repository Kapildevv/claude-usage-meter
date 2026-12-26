// The state of every office with an open Claude tab, in a few plain lines, for the office-manager agent. Reads only; costs no tokens itself.
// node office-state.js
'use strict'
const { OfficeReader } = require('../office/sources.js')
const { buildOffice } = require('../office/model.js')

const ago = (at, now) => {
  const min = Math.floor((now - at) / 60_000)
  return min < 1 ? 'under 1 min ago' : `${min} min ago`
}
const quote = s => JSON.stringify(String(s ?? '').replace(/\s+/g, ' ').slice(0, 80)) // names and jobs are data

const reader = new OfficeReader()
const look = pick => reader.snapshot({ folders: [], pick })
const open = look().repos.filter(r => r.tabs)
if (!open.length) console.log('No Claude tab is open anywhere.')
for (const { key } of open) {
  const snap = look(key)
  const office = buildOffice(snap, {})
  console.log(`REPOSITORY ${quote(snap.repo.label)}: ${office.counts.working} agents working, ${office.counts.idle} idle`)
  for (const t of office.figures.flatMap(f => f.tabs ?? [])) console.log(`  tab ${t.state === 'waiting' ? `WAITS FOR THE OWNER (${t.waits})` : t.state}${t.task ? `, title ${quote(t.task)}` : ''}`)
  for (const r of snap.runs.filter(r => r.state === 'working')) console.log(`  agent ${quote(r.type)} on ${quote(r.label)}: started ${ago(r.startedAt, snap.now)}, last sign of life ${ago(r.wroteAt, snap.now)}`)
}
