// The Office tab: the agents of one repository, drawn as an office. Read-only: the page can say "ready", ask
// for another repository from the list it was sent, or have its size kept, and nothing here talks to an agent. Nothing is read or watched while
// the tab is closed or hidden. Two things cost tokens, each within a limit the user sets: after a set of jobs huddle.js asks
// Claude once about the gaps, and manager.js asks what needs attention when something new has happened. The page can ask for neither.
'use strict'
const vscode = require('vscode')
const crypto = require('crypto')
const path = require('path')
const { OfficeReader } = require('./sources.js')
const { buildOffice } = require('./model.js')
const { Huddle, askClaude } = require('./huddle.js')
const { Manager } = require('./manager.js')
const { follow } = require('./watch.js')

const VIEW_TYPE = 'claudeOffice'
const TICK = 2000 // for what a watcher misses, and for what changes with the time alone
const SOON = 150 // the next look while today's earlier records are still being read back: the longest day seen, 25 looks, is done in a few seconds
const ZOOM = 'claudeUsageMeter.officeZoom' // the size of the tab, for the next time it is opened
const isZoom = level => Number.isInteger(level) && level >= 50 && level <= 200
const REST = 1000 // written once the wheel has come to rest: the editor sends back each value it was given, and a late one undid the next (150% became 125% again)
const ROUND = 1000 // the manager looks at all repositories, which takes longer: once a second is enough

let size // of the tab, as it was last set in this window
let keeping // the timer until it is written
let current
let reader
let huddle
let manager
let watcher
let limits // gives what the status bar read of the 5-hour and the weekly limit: nothing is read for the wall board here

const setting = (key, fallback) => vscode.workspace.getConfiguration('claudeUsageMeter').get(key, fallback)
const perDay = (key, usual, most) => Math.min(most, Math.max(0, Math.floor(Number(setting(key, usual))) || 0))

/** The command that Claude Code's own extension brings along, for when there is none on the PATH. */
function bundled() {
  const dir = vscode.extensions?.getExtension('anthropic.claude-code')?.extensionPath
  return dir ? [path.join(dir, 'resources', 'native-binary', process.platform === 'win32' ? 'claude.exe' : 'claude')] : []
}

class OfficePanel {
  static show(context) {
    if (current) {
      current.panel.reveal(undefined, false)
      return
    }
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'Claude Office', vscode.ViewColumn.Active, OfficePanel.options(context))
    current = new OfficePanel(panel, context)
  }

  static revive(panel, context) {
    panel.webview.options = OfficePanel.options(context)
    current = new OfficePanel(panel, context)
  }

  static options(context) {
    return { enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')] }
  }

  constructor(panel, context) {
    this.panel = panel
    this.context = context
    this.memory = {}
    this.repos = new Set() // the only repositories the page may ask for: those it was sent
    const icon = name => vscode.Uri.joinPath(context.extensionUri, 'media', name)
    panel.iconPath = { light: icon('tab-light.svg'), dark: icon('tab-dark.svg') }
    panel.webview.html = html(panel.webview, context.extensionUri)
    this.disposables = [
      panel.webview.onDidReceiveMessage(m => {
        if (m?.type === 'zoom') {
          if (!isZoom(m.level)) return
          size = m.level
          clearTimeout(keeping)
          keeping = setTimeout(() => this.keep(), REST)
          return
        }
        const kept = m?.type === 'ready' && (size ?? context.globalState?.get(ZOOM))
        if (isZoom(kept)) this.post({ type: 'zoom', level: kept }) // before the office: it is drawn once
        if (m?.type === 'repo' && this.repos.has(m.key)) this.pick = m.key
        else if (m?.type !== 'ready') return
        this.refresh(true)
      }),
      panel.onDidChangeViewState(() => {
        this.follow()
        if (this.visible) this.refresh(true)
      }),
      panel.onDidDispose(() => this.dispose()),
    ]
    this.timer = setInterval(() => this.visible && this.refresh(false), TICK)
    this.follow()
  }

  // The one place that asks: a closed tab throws "Webview is disposed" even for this.
  get visible() {
    return !this.disposed && this.panel.visible
  }

  /** Watches the files while the tab is visible, and only then. */
  follow() {
    if (this.visible) this.watching ??= watcher(() => this.refresh(false))
    else {
      this.watching?.close()
      this.watching = undefined
    }
  }

  /** What the manager knows and says; nothing when it is switched off. */
  managed() {
    if (!setting('officeManager', true)) return undefined
    if (!(Date.now() - this.roundAt < ROUND)) {
      this.roundAt = Date.now()
      this.offices = reader.everyone()
    }
    return manager.look(this.offices, { limit: perDay('officeManagerPerDay', 60, 200) })
  }

  /** The size, for after the editor was closed. */
  keep() {
    if (!keeping) return
    clearTimeout(keeping)
    keeping = undefined
    this.context.globalState?.update(ZOOM, size)
  }

  refresh(force) {
    if (this.disposed) return // reads nothing, and asks Claude nothing
    try {
      const folders = (vscode.workspace.workspaceFolders ?? []).map(w => w.uri.fsPath)
      const model = buildOffice({ ...reader.snapshot({ folders, pick: this.pick }), manager: this.managed(), limits: limits?.() }, this.memory)
      this.repos = new Set(model.repos.map(r => r.key))
      const found = huddle.look(this.memory.review, { limit: perDay('officeHuddlesPerDay', 20, 100), story: id => reader.story(id) })
      if (model.review) model.review.found = found
      const sig = JSON.stringify({ ...model, at: 0 })
      if (force || sig !== this.sig) {
        this.sig = sig
        this.post({ type: 'office', model })
      }
      // The next look shows what it found.
      clearTimeout(this.soon)
      if (reader.catchUp()) this.soon = setTimeout(() => this.visible && this.refresh(false), SOON)
    } catch (err) {
      this.sig = undefined // the next good look is sent whatever it holds, and clears the notice
      this.post({ type: 'error', message: String(err?.message ?? err) })
    }
  }

  // A closed tab's webview throws before any promise exists.
  post(message) {
    if (this.disposed) return
    try {
      this.panel.webview.postMessage(message).then(undefined, () => undefined)
    } catch {}
  }

  dispose() {
    this.disposed = true
    if (current === this) current = undefined // first: whatever fails below, the icon can open a new tab
    clearInterval(this.timer)
    clearTimeout(this.soon)
    this.follow()
    this.keep()
    for (const d of this.disposables) d.dispose()
  }
}

function html(webview, extensionUri) {
  const nonce = crypto.randomBytes(16).toString('base64')
  const media = name => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', name))
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${media('plan.css')}">
<link rel="stylesheet" href="${media('office.css')}">
<title>Claude Office</title>
</head>
<body class="office">
<main>
<div class="top"><h1>Office</h1><select id="repo" aria-label="Repository"></select><div id="counts"></div>
<div class="zoom" role="group" aria-label="Size of this tab"><button id="smaller" title="Smaller, only this tab (Ctrl and the mouse wheel)" aria-label="Smaller">&minus;</button><button id="size" title="Back to 100%">100%</button><button id="larger" title="Larger, only this tab (Ctrl and the mouse wheel)" aria-label="Larger">+</button></div></div>
<div id="sheet">
<p id="fault" role="alert" hidden></p>
<p id="note" hidden></p>
<div class="floorwrap"><div id="stage" role="img" aria-label="Office"><svg id="links" aria-hidden="true"></svg></div></div>
<p id="limits"></p>
<p id="done" hidden></p>
<p id="skills" hidden></p>
<section id="manager" hidden><h2>Office manager</h2><ul id="facts"></ul><p id="word"></p><p id="cost"></p></section>
<section id="review" hidden><h2>Last huddle</h2><p id="set"></p><ul id="gaps"></ul><p id="spent"></p></section>
<section id="jobs" hidden><h2>At work now</h2>
<table><thead><tr><th>Agent</th><th>Job</th><th>Doing</th><th>For</th></tr></thead><tbody id="rows"></tbody></table></section>
<p class="foot">Read from the files Claude Code keeps on this computer as soon as they change, and every 2 seconds. The manager watches every repository with an open tab, tells you what needs attention and gives no orders. Only agents with something to do are in: at work, waiting for the others that were given a job with them, or in a meeting. The others are away, and their desks keep their names. A green dot means at work, a red one not. The buttons at the top, or Ctrl and the mouse wheel, change the size of this tab alone. At the desk, green text is a command, a page that fills up an edit, a book reading, a magnifying glass a search. The light goes by this computer's clock. The board in the meeting room shows your 5-hour and weekly limits as the status bar reads them. A folder on a desk is a job its agent finished today in a tab that is still open; from the sixth on, a number says how many. Phones with the same number, joined by a dotted line, are on one call; CEO beside an agent means it is on the phone with the CEO, who stands for every open tab of this repository. When a set of jobs is over the team meets, and Claude is asked once what the gaps are. That and the manager's questions, each within its own daily limit, are all that uses tokens here. On the shelf in HR's room stands a book for each skill of this repository, up to twelve; the skills person there reads for a moment when one was changed or an open tab loaded one, and changes nothing. Coffee breaks and salaries are only for show.</p>
</div>
</main>
<script nonce="${nonce}" src="${media('office.js')}"></script>
</body>
</html>`
}

function register(context, options) {
  reader = options?.reader ?? new OfficeReader()
  watcher = options?.follow ?? follow
  limits = options?.limits
  const calls = { ask: q => askClaude({ ...q, places: bundled() }), changed: () => current?.visible && current.refresh(false) }
  huddle = options?.huddle ?? new Huddle(calls)
  manager = options?.manager ?? new Manager(calls)
  const item = vscode.window.createStatusBarItem('claudeUsageMeter.office', vscode.StatusBarAlignment.Right, 997)
  item.name = 'Claude Office'
  item.text = '$(organization)'
  item.tooltip = 'Open the Claude Office: who of this repository\'s agents is at work'
  item.command = 'claudeUsageMeter.showOffice'
  const paint = () => (setting('officeItem', true) ? item.show() : item.hide())
  paint()
  context.subscriptions.push(
    item,
    vscode.workspace.onDidChangeConfiguration(e => e.affectsConfiguration('claudeUsageMeter.officeItem') && paint()),
    vscode.commands.registerCommand('claudeUsageMeter.showOffice', () => OfficePanel.show(context)),
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      deserializeWebviewPanel: async panel => OfficePanel.revive(panel, context),
    }),
    { dispose: () => current?.panel.dispose() },
  )
}

module.exports = { register }
