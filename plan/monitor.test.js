// node --test plan/monitor.test.js
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { Monitor } = require('./monitor.js')

const wait = ms => new Promise(r => setTimeout(r, ms))

// The editor closes the output channel while the monitor shuts down. A stopped
// worker used to be reported as a crash and logged into that closed channel,
// which the editor counted as an uncaught error under the extension's Features.
test('disposing stops the worker without logging it as a crash', async () => {
  const lines = []
  const monitor = new Monitor({ folders: () => [], log: line => lines.push(line) })
  monitor.startWorker()
  assert.ok(monitor.worker, 'a worker thread started')
  const asked = monitor.request('agentDetail', { sessionFile: 'none.jsonl', agentId: 'x' }).catch(err => err)
  monitor.dispose()
  await wait(300)
  assert.deepEqual(lines, [])
  assert.equal(monitor.worker, undefined)
  assert.equal(monitor.inline, undefined, 'no stand-in engine is built on the way out')
  assert.match(String((await asked)?.message ?? ''), /disposed|stopped|^$/)
})

test('a worker that really crashes is still reported', async () => {
  const lines = []
  const monitor = new Monitor({ folders: () => [], log: line => lines.push(line), workerFile: require('path').join(__dirname, 'no-such-worker.js') })
  monitor.startWorker()
  for (let i = 0; i < 200 && !lines.length; i++) await wait(100) // a busy computer needs over a second
  await wait(100)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /Worker thread stopped|No worker thread/)
  monitor.dispose()
})
