// Looks as soon as Claude Code has written something, instead of up to two seconds later. Only says that something changed;
// sources.js reads. Where a folder cannot be watched, the look every two seconds (panel.js) goes on alone.
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')

const GAP = 250 // between two looks: four a second at most
const SOON = 40 // after the first change: whoever writes has a moment to finish
const RECORD = /\.jsonl?$/i

/** Calls `look` after a change in the folders Claude Code keeps, until closed. No change is missed: one that comes too soon waits. */
function follow(look, { home = path.join(os.homedir(), '.claude'), watch = fs.watch } = {}) {
  let timer
  let last = 0
  const changed = (_event, name) => {
    if (timer || (name && !RECORD.test(name))) return
    timer = setTimeout(() => {
      timer = undefined
      last = Date.now()
      look()
    }, Math.max(SOON, last + GAP - Date.now()))
  }
  const watchers = []
  for (const [name, recursive] of [['sessions', false], ['projects', true]]) {
    try {
      const w = watch(path.join(home, name), { recursive }, changed)
      w.on('error', () => w.close())
      watchers.push(w)
    } catch {} // not there, or no such watching on this system
  }
  return {
    close() {
      clearTimeout(timer)
      for (const w of watchers) w.close()
    },
  }
}

module.exports = { GAP, SOON, follow }
