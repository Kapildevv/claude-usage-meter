// Worker-thread entry: answers { id, op, args } with { id, ok, value | error }.
'use strict'
const { parentPort } = require('worker_threads')
const { Engine } = require('./engine.js')

const engine = new Engine()

parentPort.on('message', ({ id, op, args }) => {
  try {
    if (typeof engine[op] !== 'function') throw new Error(`unknown op ${op}`)
    parentPort.postMessage({ id, ok: true, value: engine[op](args) })
  } catch (err) {
    parentPort.postMessage({ id, ok: false, error: String(err?.stack ?? err) })
  }
})
