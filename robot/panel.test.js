// The tab against a stand-in for the editor: what it registers, the page it
// serves, and that the page can ask for nothing but a redraw.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('module')

function fakeEditor() {
  const seen = { commands: new Map(), posted: [], items: [], panels: [] }
  const gone = { dispose() {} }
  const vscode = {
    ViewColumn: { Beside: -2 },
    StatusBarAlignment: { Right: 2 },
    ThemeColor: class {
      constructor(id) {
        this.id = id
      }
    },
    Uri: { joinPath: (base, ...parts) => ({ path: [base.path, ...parts].join('/') }) },
    commands: { registerCommand: (name, run) => (seen.commands.set(name, run), gone) },
    workspace: { getConfiguration: () => ({ get: (_key, fallback) => fallback }), onDidChangeConfiguration: () => gone },
    window: {
      registerWebviewPanelSerializer: () => gone,
      createStatusBarItem(id) {
        const item = { id, shown: false, show: () => (item.shown = true), hide: () => (item.shown = false), dispose() {} }
        seen.items.push(item)
        return item
      },
      createWebviewPanel(type, title, _where, options) {
        const panel = {
          type,
          title,
          options,
          visible: true,
          reveal() {},
          // As in the editor: closing the tab tells whoever listens, which is what stops the tab's timer.
          dispose: () => panel.closed?.(),
          onDidChangeViewState: () => gone,
          onDidDispose: run => ((panel.closed = run), gone),
          webview: {
            cspSource: 'vscode-resource:',
            asWebviewUri: uri => `res:${uri.path}`,
            onDidReceiveMessage: run => ((panel.say = run), gone),
            postMessage: m => (seen.posted.push(m), Promise.resolve(true)),
          },
        }
        seen.panels.push(panel)
        return panel
      },
    },
  }
  return { vscode, seen }
}

const settle = () => new Promise(resolve => setImmediate(resolve))

test('the Robot tab: a status item, a strict page, and a page that can only ask for a redraw', async () => {
  const { vscode, seen } = fakeEditor()
  const load = Module._load
  Module._load = function (request, ...rest) {
    return request === 'vscode' ? vscode : load.call(this, request, ...rest)
  }
  const context = { extensionUri: { path: '/ext' }, subscriptions: [] }
  let reads = []
  const reader = {
    snapshot: async opts => {
      reads.push(opts)
      return { tabs: [{ id: 'a', title: 'Asks', status: 'waiting', ctx: 100_000 }, { id: 'b', title: 'Works', status: 'busy', ctx: 520_000 }], repos: [], errors: [], now: 5 }
    },
  }
  try {
    require('./panel.js').register(context, { reader })
    await settle()
    const item = seen.items[0]
    assert.equal(item.id, 'claudeUsageMeter.robot')
    assert.equal(item.text, '$(hubot) 1/2 $(bell) 2')
    assert.equal(item.command, 'claudeUsageMeter.showRobot')
    assert.equal(item.backgroundColor.id, 'statusBarItem.warningBackground')
    assert.equal(item.shown, true)
    assert.deepEqual(reads, [{ git: false }]) // the status bar never starts a git process

    seen.commands.get('claudeUsageMeter.showRobot')()
    const panel = seen.panels[0]
    assert.equal(panel.type, 'claudeRobot')
    const page = panel.webview.html
    assert.match(page, /default-src 'none'; style-src vscode-resource:; script-src 'nonce-[A-Za-z0-9+/=]+';/)
    assert.match(page, /res:\/ext\/media\/plan\.css/)
    assert.match(page, /res:\/ext\/media\/robot\.css/)
    assert.match(page, /<script nonce="[^"]+" src="res:\/ext\/media\/robot\.js"><\/script>/)
    assert.doesNotMatch(page, /\son[a-z]+=|javascript:|https?:/)
    assert.deepEqual(panel.options.localResourceRoots, [{ path: '/ext/media' }])

    reads = []
    for (const m of [{ type: 'stage', path: 'x' }, { type: 'openFile', path: 'C:/x.md' }, { type: 'run', command: 'git push' }, undefined, 'ready']) panel.say(m)
    await settle()
    assert.deepEqual(reads, [])
    assert.deepEqual(seen.posted, [])

    panel.say({ type: 'ready' })
    await settle()
    assert.deepEqual(reads, [{ git: true }])
    assert.equal(seen.posted.length, 1)
    assert.equal(seen.posted[0].type, 'robot')
    assert.deepEqual(seen.posted[0].model.needs.map(n => n.text), ['Waiting: Asks', 'Tab almost full (520k): Works'])

    seen.commands.get('claudeUsageMeter.showRobot')() // a second call shows the same tab
    assert.equal(seen.panels.length, 1)
  } finally {
    Module._load = load
    for (const d of context.subscriptions) d.dispose() // also closes the tab; a timer left running would hang this file
  }
})
