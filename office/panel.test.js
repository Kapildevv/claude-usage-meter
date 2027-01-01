// The tab against a stand-in for the editor: what it registers, the page it serves, and that the page can
// ask for a redraw or another repository, have its size kept, and nothing else.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('module')

function fakeEditor(settings = {}) {
  const seen = { commands: new Map(), posted: [], items: [], panels: [] }
  const gone = { dispose() {} }
  const vscode = {
    ViewColumn: { Active: -1 },
    StatusBarAlignment: { Right: 2 },
    Uri: { joinPath: (base, ...parts) => ({ path: [base.path, ...parts].join('/') }) },
    commands: { registerCommand: (name, run) => (seen.commands.set(name, run), gone) },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: 'C:\\work\\app' } }],
      getConfiguration: () => ({ get: (key, fallback) => settings[key] ?? fallback }),
      onDidChangeConfiguration: run => ((seen.configured = run), gone),
    },
    window: {
      registerWebviewPanelSerializer: (type, s) => ((seen.serializer = [type, s]), gone),
      createStatusBarItem(id) {
        const item = { id, shown: false, show: () => (item.shown = true), hide: () => (item.shown = false), dispose() {} }
        seen.items.push(item)
        return item
      },
      createWebviewPanel(type, title, _where, options) {
        // As in the editor: a closed tab throws whatever it is asked, already while it tells that it was closed.
        let closed = false
        let visible = true
        const open = value => {
          if (closed) throw new Error('Webview is disposed')
          return value
        }
        const webview = {
          cspSource: 'vscode-resource:',
          asWebviewUri: uri => `res:${uri.path}`,
          onDidReceiveMessage: run => ((panel.say = run), gone),
          postMessage: m => (seen.posted.push(m), Promise.resolve(true)),
        }
        const panel = {
          type,
          title,
          options,
          get visible() {
            return open(visible)
          },
          get webview() {
            return open(webview)
          },
          reveal: () => open((seen.revealed = true)),
          dispose() {
            if (closed) return
            closed = true
            panel.closed?.()
          },
          onDidChangeViewState: run => ((panel.shift = now => ((visible = now), run())), gone),
          onDidDispose: run => ((panel.closed = run), gone),
        }
        seen.panels.push(panel)
        return panel
      },
    },
  }
  return { vscode, seen }
}
const snapshot = pick => ({ repo: { key: pick ?? 'app', label: 'app' }, repos: [{ key: 'app', label: 'app', tabs: 1 }, { key: 'other', label: 'other', tabs: 1 }], roster: [], tabs: [{ id: 't1', title: 'Build', status: 'busy', startedAt: 1 }], runs: [], lastJobs: {}, now: 5 })

test('the Office tab: opens, draws, and obeys only three words from its page', () => {
  const settings = {}
  const { vscode, seen } = fakeEditor(settings)
  const load = Module._load
  Module._load = function (request, ...rest) {
    return request === 'vscode' ? vscode : load.call(this, request, ...rest)
  }
  const context = { extensionUri: { path: '/ext' }, subscriptions: [] }
  let reads = []
  let broken = false
  let everyone = 0
  const back = []
  const reader = {
    catchUp: () => void back.push(seen.posted.length),
    everyone: () => (everyone++, ['offices']),
    snapshot(opts) {
      reads.push(opts)
      if (broken) throw new Error('disk gone')
      return snapshot(opts.pick)
    },
  }
  try {
    const looks = []
    const huddle = { look: (set, opts) => (looks.push([set?.over, opts.limit, typeof opts.story]), { state: 'off' }) }
    const orders = []
    const manager = { look: (offices, opts) => (orders.push([offices, opts.limit]), { facts: [], say: 'calm', calling: true, calls: 0, tokens: 0, limit: opts.limit }) }
    const watched = []
    const follow = look => {
      const w = { look, closed: false, close: () => (w.closed = true) }
      watched.push(w)
      return w
    }
    let reading = { five: { percent: 18, resetsAt: '2026-12-26T16:12:00Z' }, week: { percent: 77, resetsAt: '2026-12-29T14:00:00Z' }, at: 4 }
    require('./panel.js').register(context, { reader, huddle, manager, follow, limits: () => reading })
    assert.deepEqual([seen.items[0].id, seen.items[0].command, seen.items[0].shown], ['claudeUsageMeter.office', 'claudeUsageMeter.showOffice', true])
    assert.deepEqual([reads, watched], [[], []]) // nothing is read or watched until the tab is open
    settings.officeItem = false
    seen.configured({ affectsConfiguration: () => true })
    assert.equal(seen.items[0].shown, false)

    seen.commands.get('claudeUsageMeter.showOffice')()
    const panel = seen.panels[0]
    assert.deepEqual([panel.type, seen.serializer[0]], ['claudeOffice', 'claudeOffice'])
    const page = panel.webview.html
    assert.match(page, /default-src 'none'; style-src vscode-resource:; script-src 'nonce-[A-Za-z0-9+/=]+';/)
    assert.match(page, /<script nonce="[^"]+" src="res:\/ext\/media\/office\.js"><\/script>/)
    assert.doesNotMatch(page, /\son[a-z]+=|javascript:|https?:|style="/)
    assert.deepEqual(panel.options.localResourceRoots, [{ path: '/ext/media' }])

    for (const m of [{ type: 'run', command: 'git push' }, { type: 'openFile', path: 'C:/x' }, { type: 'repo', key: 42 }, { type: 'repo', key: 'C:/Windows' }, undefined, 'ready']) panel.say(m)
    assert.deepEqual([reads, seen.posted], [[], []])

    panel.say({ type: 'ready' })
    assert.deepEqual(back, [1]) // the day's earlier part of the records: after the picture is out, not before
    assert.deepEqual(reads, [{ folders: ['C:\\work\\app'], pick: undefined }])
    assert.equal(seen.posted[0].type, 'office')
    assert.equal(seen.posted[0].model.figures[0].key, 'ceo')
    assert.deepEqual(seen.posted[0].model.limits, reading) // for the wall board: what the status bar read, and nothing read for it here
    assert.match(page, /<p id="limits"><\/p>/)
    assert.match(page, /<p id="skills" hidden><\/p>/)

    panel.say({ type: 'repo', key: 'other' }) // on the list it was sent
    assert.equal(reads[1].pick, 'other')

    // The page can start no call: it is asked only when a look is taken, with the limit from the user's own settings.
    assert.deepEqual(looks, [[undefined, 20, 'function'], [undefined, 20, 'function']])
    settings.officeHuddlesPerDay = 5000
    panel.say({ type: 'ready' })
    assert.equal(looks.at(-1)[1], 100)

    // The manager: beside the CEO in the picture, asked about all repositories at most once a second, within its own limit.
    const model = seen.posted[0].model
    assert.deepEqual([model.manager.say, model.figures.find(f => f.key === 'manager').state], ['calm', 'working'])
    assert.deepEqual([orders[0], everyone], [[['offices'], 60], 1])
    settings.officeManagerPerDay = 9999
    panel.say({ type: 'ready' })
    assert.equal(orders.at(-1)[1], 200)
    settings.officeManager = false
    const asked = orders.length
    panel.say({ type: 'ready' })
    assert.deepEqual([orders.length, seen.posted.at(-1).model.manager, seen.posted.at(-1).model.figures.some(f => f.key === 'manager')], [asked, undefined, false])

    // A file changed: a look at once. Hidden: no watching. Shown again: a look, and watching again.
    const before = reads.length
    watched[0].look()
    assert.equal(reads.length, before + 1)
    // Nothing new: nothing sent. The limits alone changed: sent. No reading: sent as none.
    const sent = seen.posted.length
    const caught = back.length
    watched[0].look()
    assert.deepEqual([seen.posted.length, back.length], [sent, caught + 1]) // read on all the same
    reading = { ...reading, five: { percent: 19, resetsAt: '2026-12-26T16:12:00Z' } }
    watched[0].look()
    assert.deepEqual([seen.posted.length, seen.posted.at(-1).model.limits.five.percent], [sent + 1, 19])
    reading = undefined
    watched[0].look()
    assert.deepEqual([seen.posted.length, seen.posted.at(-1).model.limits], [sent + 2, undefined])
    panel.shift(false)
    assert.deepEqual([watched.length, watched[0].closed, reads.length], [1, true, before + 4])
    panel.shift(true)
    assert.deepEqual([watched.length, watched[1].closed, reads.length], [2, false, before + 5])
    panel.shift(true) // moved to another column
    assert.equal(watched.length, 2)
    seen.watched = watched

    broken = true
    panel.say({ type: 'ready' })
    assert.deepEqual(seen.posted.at(-1), { type: 'error', message: 'disk gone' })

    seen.commands.get('claudeUsageMeter.showOffice')()
    assert.deepEqual([seen.panels.length, seen.revealed], [1, true])
  } finally {
    Module._load = load
    for (const d of context.subscriptions) d.dispose() // also closes the tab; a timer left running would hang this file
    assert.ok(seen.watched?.every(w => w.closed))
  }
})

test('the size of the Office tab is kept for the next time, and no other number or word is', () => {
  const { vscode, seen } = fakeEditor()
  const load = Module._load
  Module._load = function (request, ...rest) {
    return request === 'vscode' ? vscode : load.call(this, request, ...rest)
  }
  const kept = new Map()
  const context = { extensionUri: { path: '/ext' }, subscriptions: [], globalState: { get: key => kept.get(key), update: (key, value) => (kept.set(key, value), Promise.resolve()) } }
  let reads = 0
  const reader = { catchUp: () => false, everyone: () => [], snapshot: opts => (reads++, snapshot(opts.pick)) }
  const quiet = { look: () => undefined }
  delete require.cache[require.resolve('./panel.js')] // it holds the editor of the test before
  try {
    require('./panel.js').register(context, { reader, huddle: quiet, manager: quiet, follow: () => ({ close() {} }) })
    const open = () => {
      seen.commands.get('claudeUsageMeter.showOffice')()
      return seen.panels.at(-1)
    }
    const first = open()
    for (const id of ['smaller', 'size', 'larger']) assert.match(first.webview.html, new RegExp(`<button id="${id}"`))
    first.say({ type: 'ready' })
    assert.deepEqual(seen.posted.map(m => m.type), ['office']) // nothing kept yet: the page stays as it is
    const before = reads
    first.say({ type: 'zoom', level: 125 })
    assert.deepEqual([reads, seen.posted.length], [before, 1]) // nothing read or sent for it
    for (const level of [49, 201, 110.5, '150', NaN, null, undefined, { valueOf: () => 150 }]) first.say({ type: 'zoom', level })
    first.dispose()
    assert.deepEqual([...kept.values()], [125])
    seen.posted.length = 0
    open().say({ type: 'ready' })
    assert.deepEqual(seen.posted.map(m => [m.type, m.level]), [['zoom', 125], ['office', undefined]]) // the size first: the office is drawn once
    // What somebody else left there is not passed on.
    for (const key of kept.keys()) kept.set(key, '125%')
    for (const d of context.subscriptions) d.dispose()
    delete require.cache[require.resolve('./panel.js')]
    require('./panel.js').register(context, { reader, huddle: quiet, manager: quiet, follow: () => ({ close() {} }) })
    seen.posted.length = 0
    open().say({ type: 'ready' })
    assert.deepEqual(seen.posted.map(m => m.type), ['office'])
  } finally {
    Module._load = load
    for (const d of context.subscriptions) d.dispose()
  }
})

test('turning the wheel: every step is known at once, the editor is told the last one only, and a late answer of its own undoes nothing', t => {
  const { vscode, seen } = fakeEditor()
  const load = Module._load
  Module._load = function (request, ...rest) {
    return request === 'vscode' ? vscode : load.call(this, request, ...rest)
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // As in the editor: what was written comes back a little later and replaces everything held, also what is newer. So 150% became 125% again.
  let held = {}
  const written = []
  const globalState = {
    get: key => held[key],
    update(key, value) {
      held = { ...held, [key]: value }
      const back = { ...held }
      written.push(value)
      setTimeout(() => (held = back), 300)
      return Promise.resolve()
    },
  }
  const reader = { catchUp: () => false, everyone: () => [], snapshot: opts => snapshot(opts.pick) }
  const quiet = { look: () => undefined }
  const context = { extensionUri: { path: '/ext' }, subscriptions: [], globalState }
  const start = () => {
    delete require.cache[require.resolve('./panel.js')]
    require('./panel.js').register(context, { reader, huddle: quiet, manager: quiet, follow: () => ({ close() {} }) })
  }
  const open = () => {
    seen.commands.get('claudeUsageMeter.showOffice')()
    const panel = seen.panels.at(-1)
    seen.posted.length = 0
    panel.say({ type: 'ready' })
    return [panel, seen.posted.find(m => m.type === 'zoom')?.level]
  }
  try {
    start()
    const [panel] = open()
    for (const level of [110, 125, 150]) {
      panel.say({ type: 'zoom', level })
      t.mock.timers.tick(100)
    }
    panel.dispose() // closed at once
    assert.equal(open()[1], 150)
    t.mock.timers.tick(5000)
    assert.deepEqual([open()[1], written], [150, [150]])
    start() // the editor was started again
    assert.equal(open()[1], 150)
    // Closed for good before the wait is over: kept all the same.
    seen.panels.at(-1).say({ type: 'zoom', level: 90 })
    for (const d of context.subscriptions) d.dispose()
    assert.equal(written.at(-1), 90)
  } finally {
    Module._load = load
    for (const d of context.subscriptions) d.dispose()
  }
})

test('what a huddle and the manager may cost is the user\'s own setting: a repository cannot raise it', () => {
  const props = require('../package.json').contributes.configuration.properties
  const of = name => {
    const p = (Array.isArray(props) ? Object.assign({}, ...props) : props)[`claudeUsageMeter.${name}`]
    return [p.scope, p.default, p.minimum, p.maximum]
  }
  assert.deepEqual(of('officeHuddlesPerDay'), ['application', 20, 0, 100])
  assert.deepEqual(of('officeManagerPerDay'), ['application', 60, 0, 200])
  assert.deepEqual(of('officeManager'), ['application', true, undefined, undefined])
})

test('while today\'s records are read back the tab looks again soon, and not once it is hidden or closed', t => {
  const { vscode, seen } = fakeEditor()
  const load = Module._load
  Module._load = function (request, ...rest) {
    return request === 'vscode' ? vscode : load.call(this, request, ...rest)
  }
  const context = { extensionUri: { path: '/ext' }, subscriptions: [] }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let left = 3
  let looks = 0
  const reader = { everyone: () => [], snapshot: opts => (looks++, snapshot(opts.pick)), catchUp: () => left > 0 && left-- > 0 }
  const quiet = { look: () => undefined }
  delete require.cache[require.resolve('./panel.js')] // it holds the editor of the test before
  try {
    require('./panel.js').register(context, { reader, huddle: quiet, manager: quiet, follow: () => ({ close() {} }) })
    seen.commands.get('claudeUsageMeter.showOffice')()
    const panel = seen.panels[0]
    panel.say({ type: 'ready' })
    for (let i = 0; i < 20; i++) t.mock.timers.tick(200)
    assert.equal(looks, 4) // the first, and one after each part that was read
    left = 1
    panel.say({ type: 'ready' })
    panel.shift(false)
    t.mock.timers.tick(2000)
    assert.equal(looks, 5)
    left = 1
    panel.shift(true)
    for (const d of context.subscriptions) d.dispose()
    t.mock.timers.tick(2000)
    assert.equal(looks, 6)
  } finally {
    Module._load = load
    for (const d of context.subscriptions) d.dispose()
  }
})

test('a closed tab: nothing goes on behind it, and the icon opens a new one', () => {
  const { vscode, seen } = fakeEditor()
  const load = Module._load
  let calls
  class Asked {
    constructor(given) {
      calls = given
    }
    look() {}
  }
  Module._load = function (request, ...rest) {
    if (request === 'vscode') return vscode
    const got = load.call(this, request, ...rest)
    return request === './huddle.js' ? { ...got, Huddle: Asked } : got
  }
  const context = { extensionUri: { path: '/ext' }, subscriptions: [] }
  let looks = 0
  const reader = { everyone: () => [], snapshot: opts => (looks++, snapshot(opts.pick)), catchUp: () => false }
  const watched = []
  const follow = () => {
    const w = { closed: false, close: () => (w.closed = true) }
    watched.push(w)
    return w
  }
  delete require.cache[require.resolve('./panel.js')] // it holds the editor of the test before
  try {
    require('./panel.js').register(context, { reader, manager: { look: () => undefined }, follow })
    const click = seen.commands.get('claudeUsageMeter.showOffice')
    click()
    seen.panels[0].say({ type: 'ready' })
    calls.changed() // an answer came while the tab was open: shown at once
    assert.equal(looks, 2)

    seen.panels[0].dispose() // the user closes the tab
    assert.deepEqual(watched.map(w => w.closed), [true])
    calls.changed() // the answer to a question asked before that
    assert.equal(looks, 2)

    click()
    assert.deepEqual([seen.panels.length, seen.revealed, watched.map(w => w.closed)], [2, undefined, [true, false]])
    seen.panels[1].say({ type: 'ready' })
    assert.equal(looks, 3)
  } finally {
    Module._load = load
    for (const d of context.subscriptions) d.dispose()
  }
})
