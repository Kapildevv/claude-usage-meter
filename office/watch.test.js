// Files that change trigger a look: soon, never more than four a second, and always once more after the last change.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('events')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { GAP, SOON, follow } = require('./watch.js')

/** Stand-ins for the folders: `change` is a file event in the first or second of them. */
function folders({ missing } = {}) {
  const open = []
  const watch = (dir, options, run) => {
    if (dir.endsWith(missing)) throw new Error('ENOENT')
    const w = Object.assign(new EventEmitter(), { dir, options, run, closed: false, close: () => (w.closed = true) })
    open.push(w)
    return w
  }
  return { open, watch, change: (i, name) => open[i].run('change', name) }
}

test('the two folders of Claude Code are watched, and nothing else', () => {
  const f = folders()
  const w = follow(() => undefined, { home: '/h', watch: f.watch })
  assert.deepEqual(f.open.map(x => [path.basename(x.dir), Boolean(x.options.recursive)]), [['sessions', false], ['projects', true]])
  w.close()
  assert.ok(f.open.every(x => x.closed))
})

test('one change, one look; a storm of them, four a second and one after the last', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  const f = folders()
  const looks = []
  const w = follow(() => looks.push(Date.now()), { home: '/h', watch: f.watch })
  f.change(0, '11.json')
  assert.equal(looks.length, 0) // the file may be half written
  t.mock.timers.tick(SOON)
  assert.equal(looks.length, 1)
  t.mock.timers.tick(5000)
  assert.equal(looks.length, 1)
  for (let i = 0; i < 200; i++) {
    f.change(1, 'app\\s1\\subagents\\agent-a.jsonl')
    t.mock.timers.tick(10) // two seconds of it
  }
  assert.ok(looks.length >= 7 && looks.length <= 10, `${looks.length} looks`)
  for (let i = 1; i < looks.length; i++) assert.ok(looks[i] - looks[i - 1] >= GAP)
  const last = Date.now()
  t.mock.timers.tick(GAP)
  assert.ok(looks.at(-1) >= last - 10, 'the last change was seen')
  const all = looks.length
  f.change(1, 'app\\s1.jsonl')
  w.close()
  t.mock.timers.tick(5000)
  assert.equal(looks.length, all) // nothing after the tab was hidden
})

test('only records count; a change without a name could be one', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  const f = folders()
  let looks = 0
  const w = follow(() => looks++, { home: '/h', watch: f.watch })
  for (const name of ['app\\memory\\note.md', 'app\\s1\\tool-results\\x.txt', 'app']) f.change(1, name)
  t.mock.timers.tick(1000)
  assert.equal(looks, 0)
  f.change(1, null)
  t.mock.timers.tick(1000)
  assert.equal(looks, 1)
  w.close()
})

test('a folder that is not there, or a watcher that breaks, is no fault: the look every two seconds goes on', () => {
  const f = folders({ missing: 'projects' })
  const w = follow(() => undefined, { home: '/h', watch: f.watch })
  assert.equal(f.open.length, 1)
  f.open[0].emit('error', new Error('gone'))
  assert.ok(f.open[0].closed)
  w.close()
})

test('real files: a change in either folder is seen well before the next two seconds', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-'))
  const deep = path.join(home, 'projects', 'app', 's1', 'subagents')
  fs.mkdirSync(path.join(home, 'sessions'))
  fs.mkdirSync(deep, { recursive: true })
  let seen
  const w = follow(() => seen?.(performance.now()), { home })
  try {
    for (const file of [path.join(home, 'sessions', '11.json'), path.join(deep, 'agent-a.jsonl')]) {
      await new Promise(r => setTimeout(r, 300))
      const from = performance.now()
      const at = await new Promise((done, fail) => {
        seen = done
        setTimeout(() => fail(new Error(`no look for ${file}`)), 1900).unref()
        fs.writeFileSync(file, '{}\n')
      })
      assert.ok(at - from < 1000, `${Math.round(at - from)} ms`)
    }
  } finally {
    w.close()
  }
})
