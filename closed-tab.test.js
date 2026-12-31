// "Webview is disposed": the editor throws that when a closed tab is asked anything, whether it is visible too. In the clean-up of a
// tab it is worst: what comes after never runs, the icon stays bound to the dead tab, and its work goes on (0.10.0 to 0.16.0).
// Every tab of this extension goes through the same here. A new one fails the first test until it is added to TABS.
'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('module')
const fs = require('fs')
const path = require('path')

/** A stand-in that is as strict as the editor about closed tabs, and like it notes what a listener throws instead of passing it on. */
function strictEditor() {
  const seen = { commands: new Map(), panels: [], posted: [], errors: [], brokenCleanup: false }
  const gone = { dispose() {} }
  const event = () => {
    const listeners = new Set()
    const on = run => {
      listeners.add(run)
      return {
        dispose() {
          if (seen.brokenCleanup) throw new Error('clean-up broke')
          listeners.delete(run)
        },
      }
    }
    on.fire = value => {
      for (const run of [...listeners]) {
        try {
          run(value)
        } catch (err) {
          seen.errors.push(err.message)
        }
      }
    }
    return on
  }
  const vscode = {
    ViewColumn: { Active: -1, Beside: -2, One: 1 },
    StatusBarAlignment: { Right: 2 },
    ThemeColor: class {},
    Uri: { joinPath: (base, ...parts) => ({ path: [base.path, ...parts].join('/') }) },
    commands: { registerCommand: (name, run) => (seen.commands.set(name, run), gone) },
    workspace: { workspaceFolders: [{ uri: { fsPath: 'C:\\work\\app' } }], getConfiguration: () => ({ get: (_key, fallback) => fallback }), onDidChangeConfiguration: () => gone },
    window: {
      registerWebviewPanelSerializer: () => gone,
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
      createWebviewPanel() {
        let closed = false
        const open = value => {
          if (closed) throw new Error('Webview is disposed')
          return value
        }
        const said = event()
        const moved = event()
        const ended = event()
        const webview = { cspSource: 'x:', asWebviewUri: uri => uri.path, onDidReceiveMessage: said, postMessage: m => (seen.posted.push(m), Promise.resolve(true)) }
        const panel = {
          get visible() {
            return open(true)
          },
          get webview() {
            return open(webview)
          },
          reveal: () => open(),
          onDidChangeViewState: moved,
          onDidDispose: ended,
          dispose() {
            if (closed) return
            closed = true
            ended.fire()
          },
          say: said.fire,
          move: moved.fire,
        }
        seen.panels.push(panel)
        return panel
      },
    },
  }
  return { vscode, seen, event }
}

// How each tab is started, with every reading counted and held back until `held` lets it go. `stir`: what may still reach it from outside.
const TABS = {
  office: (register, context, { read, seen }) => {
    const looks = []
    const quiet = { look: () => undefined }
    const snapshot = () => (read(), { repo: { key: 'app', label: 'app' }, repos: [{ key: 'app', label: 'app', tabs: 1 }], roster: [], tabs: [], runs: [], lastJobs: {}, now: 5 })
    const follow = look => {
      looks.push(look)
      return {
        close() {
          if (seen.brokenCleanup) throw new Error('clean-up broke')
          looks.splice(looks.indexOf(look), 1)
        },
      }
    }
    register(context, { reader: { snapshot, everyone: () => [], catchUp: () => true }, huddle: quiet, manager: quiet, follow })
    return { command: 'claudeUsageMeter.showOffice', stir: () => looks.forEach(look => look()) }
  },
  plan: (register, context, { read, held, event }) => {
    const changed = event()
    const build = () => (read(), held().then(() => ({ signature: 's', model: { sessionId: 's1' } })))
    register(context, { onChange: changed, watching: false, projectDir: () => 'C:\\none', build }, () => ({ five: 1 }))
    return { command: 'claudeUsageMeter.showPlan', stir: changed.fire }
  },
  robot: (register, context, { read, held }) => {
    // Without git it is the status bar item that reads, tab or no tab.
    const snapshot = ({ git }) => (git && read(), held().then(() => ({ tabs: [], repos: [], errors: [], now: 5 })))
    register(context, { reader: { snapshot } })
    return { command: 'claudeUsageMeter.showRobot', stir() {} }
  },
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve))
}

async function withTab(t, name, run) {
  const { vscode, seen, event } = strictEditor()
  const file = path.join(__dirname, name, 'panel.js')
  const load = Module._load
  Module._load = function (request, parent, ...rest) {
    if (request === 'vscode') return vscode
    const got = load.call(this, request, parent, ...rest)
    return name === 'plan' && request === './sources.js' && parent.filename === file ? { ...got, listSessions: () => [{ id: 's1', file: 's1.jsonl', title: 'One', mtime: 1 }], liveSessions: () => [] } : got
  }
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const context = { extensionUri: { path: '/ext' }, subscriptions: [] }
  const work = { reads: 0, wait: Promise.resolve() }
  delete require.cache[file] // it may hold the editor of another test
  try {
    const { register } = require(file)
    const { command, stir } = TABS[name](register, context, { seen, event, read: () => work.reads++, held: () => work.wait })
    await run({ seen, work, click: seen.commands.get(command), stir })
  } finally {
    Module._load = load
    delete require.cache[file]
    seen.brokenCleanup = false
    for (const d of context.subscriptions) d.dispose()
  }
}

/** Everything that may still knock at a closed tab: its timers, the files it watched, a last word of the editor about it. */
async function knock(t, panel, stir) {
  for (let i = 0; i < 24; i++) {
    t.mock.timers.tick(2500)
    stir()
    panel.move()
    await settle()
  }
}

test('every tab of the extension is tried here', () => {
  const tabs = fs.readdirSync(__dirname, { withFileTypes: true }).filter(d => d.isDirectory() && fs.existsSync(path.join(__dirname, d.name, 'panel.js')))
  assert.deepEqual(tabs.map(d => d.name).sort(), Object.keys(TABS).sort())
})

for (const name of Object.keys(TABS)) {
  test(`${name}: only the one safe place asks the editor whether the tab is visible`, () => {
    const code = fs.readFileSync(path.join(__dirname, name, 'panel.js'), 'utf8')
    assert.deepEqual(code.match(/.*\bpanel\??\.visible\b.*/g)?.map(l => l.trim()), ['return !this.disposed && this.panel.visible'])
  })

  test(`${name}: closed while it reads: no error, no more reading, and the icon opens a new one, again and again`, async t => {
    await withTab(t, name, async ({ seen, work, click, stir }) => {
      for (let round = 1; round <= 3; round++) {
        click()
        assert.equal(seen.panels.length, round)
        const panel = seen.panels.at(-1)
        panel.say({ type: 'ready' })
        await settle()
        let before = work.reads
        await knock(t, panel, stir)
        assert.ok(work.reads > before && seen.posted.length, 'an open tab reads and draws, or this test proves nothing')

        let go
        work.wait = new Promise(resolve => (go = resolve))
        panel.say({ type: 'ready' })
        panel.dispose()
        before = [work.reads, seen.posted.length]
        go()
        await knock(t, panel, stir)
        assert.deepEqual([seen.errors, work.reads, seen.posted.length], [[], ...before])
      }
    })
  })

  test(`${name}: even when its clean-up breaks, a closed tab does nothing more and the icon opens a new one`, async t => {
    await withTab(t, name, async ({ seen, work, click, stir }) => {
      click()
      const panel = seen.panels[0]
      panel.say({ type: 'ready' })
      await settle()
      seen.brokenCleanup = true
      panel.dispose()
      seen.brokenCleanup = false
      const before = [work.reads, seen.posted.length]
      await knock(t, panel, stir)
      assert.deepEqual([seen.errors, work.reads, seen.posted.length], [['clean-up broke'], ...before])
      click()
      assert.equal(seen.panels.length, 2)
    })
  })
}
