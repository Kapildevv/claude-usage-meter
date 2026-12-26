// The Office tab: the agents of one repository, drawn as an office. Read-only: the page can say "ready" or ask
// for another repository from the list it was sent, and nothing here talks to an agent. Nothing is read while the tab
// is closed or hidden. One thing costs tokens: after a set of jobs huddle.js asks Claude once about the gaps, within
// the limit the user sets. The page cannot ask for that.
'use strict'
const vscode = require('vscode')
const crypto = require('crypto')
const path = require('path')
const { OfficeReader } = require('./sources.js')
const { buildOffice } = require('./model.js')
const { Huddle, askClaude } = require('./huddle.js')

const VIEW_TYPE = 'claudeOffice'
const TICK = 2000

let current
let reader
let huddle

const perDay = () => Math.min(100, Math.max(0, Math.floor(Number(vscode.workspace.getConfiguration('claudeUsageMeter').get('officeHuddlesPerDay', 20))) || 0))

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
    this.memory = {}
    this.repos = new Set() // the only repositories the page may ask for: those it was sent
    const icon = name => vscode.Uri.joinPath(context.extensionUri, 'media', name)
    panel.iconPath = { light: icon('tab-light.svg'), dark: icon('tab-dark.svg') }
    panel.webview.html = html(panel.webview, context.extensionUri)
    this.disposables = [
      panel.webview.onDidReceiveMessage(m => {
        if (m?.type === 'repo' && this.repos.has(m.key)) this.pick = m.key
        else if (m?.type !== 'ready') return
        this.refresh(true)
      }),
      panel.onDidChangeViewState(() => panel.visible && this.refresh(true)),
      panel.onDidDispose(() => this.dispose()),
    ]
    this.timer = setInterval(() => panel.visible && this.refresh(false), TICK)
  }

  refresh(force) {
    try {
      const folders = (vscode.workspace.workspaceFolders ?? []).map(w => w.uri.fsPath)
      const model = buildOffice(reader.snapshot({ folders, pick: this.pick }), this.memory)
      this.repos = new Set(model.repos.map(r => r.key))
      const found = huddle.look(this.memory.review, { limit: perDay(), story: id => reader.story(id) })
      if (model.review) model.review.found = found
      const sig = JSON.stringify({ ...model, at: 0 })
      if (!force && sig === this.sig) return
      this.sig = sig
      this.post({ type: 'office', model })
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
    clearInterval(this.timer)
    for (const d of this.disposables) d.dispose()
    if (current === this) current = undefined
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
<div class="top"><h1>Office</h1><select id="repo" aria-label="Repository"></select><div id="counts"></div></div>
<p id="fault" role="alert" hidden></p>
<p id="note" hidden></p>
<div class="floorwrap"><div id="stage" role="img" aria-label="Office"><svg id="links" aria-hidden="true"></svg></div></div>
<section id="review" hidden><h2>Last huddle</h2><p id="set"></p><ul id="gaps"></ul><p id="spent"></p></section>
<section id="jobs" hidden><h2>At work now</h2>
<table><thead><tr><th>Agent</th><th>Job</th><th>Doing</th><th>For</th></tr></thead><tbody id="rows"></tbody></table></section>
<p class="foot">Read every 2 seconds from the files Claude Code keeps on this computer. A green dot means at work, a red one idle. Phones with the same number, joined by a dotted line, are on one call; CEO beside an agent means it is on the phone with the CEO, who stands for every open tab of this repository. When a set of jobs is over the team meets, and Claude is asked once what the gaps are: that is the only thing here that uses tokens. Coffee breaks, HR and salaries are only for show.</p>
</main>
<script nonce="${nonce}" src="${media('office.js')}"></script>
</body>
</html>`
}

function register(context, options) {
  reader = options?.reader ?? new OfficeReader()
  huddle = options?.huddle ?? new Huddle({ ask: q => askClaude({ ...q, places: bundled() }), changed: () => current?.panel.visible && current.refresh(false) })
  const item = vscode.window.createStatusBarItem('claudeUsageMeter.office', vscode.StatusBarAlignment.Right, 997)
  item.name = 'Claude Office'
  item.text = '$(organization)'
  item.tooltip = 'Open the Claude Office: this repository\'s agents, at work or idle'
  item.command = 'claudeUsageMeter.showOffice'
  const paint = () => (vscode.workspace.getConfiguration('claudeUsageMeter').get('officeItem', true) ? item.show() : item.hide())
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
