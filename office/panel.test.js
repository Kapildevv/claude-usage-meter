// The tab against a stand-in for the editor: what it registers, the page it serves, and that the page can
// ask for a redraw or another repository and nothing else.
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
        const panel = {
          type,
          title,
          options,
          visible: true,
          reveal: () => (seen.revealed = true),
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
const snapshot = pick => ({ repo: { key: pick ?? 'app', label: 'app' }, repos: [{ key: 'app', label: 'app', tabs: 1 }, { key: 'other', label: 'other', tabs: 1 }], roster: [], tabs: [{ id: 't1', title: 'Build', status: 'busy', startedAt: 1 }], runs: [], lastJobs: {}, now: 5 })

test('the Office tab: opens, draws, and obeys only two words from its page', () => {
  const settings = {}
  const { vscode, seen } = fakeEditor(settings)
  const load = Module._load
  Module._load = function (request, ...rest) {
    return request === 'vscode' ? vscode : load.call(this, request, ...rest)
  }
  const context = { extensionUri: { path: '/ext' }, subscriptions: [] }
  let reads = []
  let broken = false
  const reader = {
    snapshot(opts) {
      reads.push(opts)
      if (broken) throw new Error('disk gone')
      return snapshot(opts.pick)
    },
  }
  try {
    const looks = []
    const huddle = { look: (set, opts) => (looks.push([set?.over, opts.limit, typeof opts.story]), { state: 'off' }) }
    require('./panel.js').register(context, { reader, huddle })
    assert.deepEqual([seen.items[0].id, seen.items[0].command, seen.items[0].shown], ['claudeUsageMeter.office', 'claudeUsageMeter.showOffice', true])
    assert.deepEqual(reads, []) // nothing is read until the tab is open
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
    assert.deepEqual(reads, [{ folders: ['C:\\work\\app'], pick: undefined }])
    assert.equal(seen.posted[0].type, 'office')
    assert.equal(seen.posted[0].model.figures[0].key, 'ceo')

    panel.say({ type: 'repo', key: 'other' }) // on the list it was sent
    assert.equal(reads[1].pick, 'other')

    // The page can start no call: it is asked only when a look is taken, with the limit from the user's own settings.
    assert.deepEqual(looks, [[undefined, 20, 'function'], [undefined, 20, 'function']])
    settings.officeHuddlesPerDay = 5000
    panel.say({ type: 'ready' })
    assert.equal(looks.at(-1)[1], 100)

    broken = true
    panel.say({ type: 'ready' })
    assert.deepEqual(seen.posted.at(-1), { type: 'error', message: 'disk gone' })

    seen.commands.get('claudeUsageMeter.showOffice')()
    assert.deepEqual([seen.panels.length, seen.revealed], [1, true])
  } finally {
    Module._load = load
    for (const d of context.subscriptions) d.dispose() // also closes the tab; a timer left running would hang this file
  }
})

test('what a huddle may cost is the user\'s own setting: a repository cannot raise it', () => {
  const props = require('../package.json').contributes.configuration.properties
  const p = (Array.isArray(props) ? Object.assign({}, ...props) : props)['claudeUsageMeter.officeHuddlesPerDay']
  assert.deepEqual([p.scope, p.default, p.minimum, p.maximum], ['application', 20, 0, 100])
})
