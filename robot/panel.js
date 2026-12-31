// The Robot tab and its status bar item: every open Claude Code tab on this
// computer and the repositories they work in. Read-only: the page can only say
// "ready", and nothing here writes a file, runs a command for the page, or
// focuses, messages or closes a tab.
'use strict'
const vscode = require('vscode')
const crypto = require('crypto')
const { Reader } = require('./sources.js')
const { buildRobot, statusText } = require('./model.js')

const VIEW_TYPE = 'claudeRobot'
const TICK = 5000 // while the tab is visible: sessions every tick, git at most every 30 s per repository
const ITEM_TICK = 20_000 // the status bar item: registry and transcript tails only, never a git process

let current
let reader

class RobotPanel {
  static show(context) {
    if (current) {
      current.panel.reveal(undefined, false)
      return
    }
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'Claude Robot', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, RobotPanel.options(context))
    current = new RobotPanel(panel, context)
  }

  static revive(panel, context) {
    panel.webview.options = RobotPanel.options(context)
    current = new RobotPanel(panel, context)
  }

  static options(context) {
    return { enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')] }
  }

  constructor(panel, context) {
    this.panel = panel
    const icon = name => vscode.Uri.joinPath(context.extensionUri, 'media', name)
    panel.iconPath = { light: icon('tab-light.svg'), dark: icon('tab-dark.svg') }
    panel.webview.html = html(panel.webview, context.extensionUri)
    this.disposables = [
      // The only message the page may send. Anything else is dropped.
      panel.webview.onDidReceiveMessage(m => m?.type === 'ready' && this.refresh(true)),
      panel.onDidChangeViewState(() => this.visible && this.refresh(true)),
      panel.onDidDispose(() => this.dispose()),
    ]
    this.timer = setInterval(() => this.visible && this.refresh(false), TICK)
  }

  // The one place that asks: a closed tab throws "Webview is disposed" even for this.
  get visible() {
    return !this.disposed && this.panel.visible
  }

  async refresh(force) {
    // One read at a time; a request that lands meanwhile runs once it is done.
    if (this.busy) {
      this.again = this.again || (force ? 'force' : 'soft')
      return
    }
    this.busy = true
    try {
      const model = buildRobot(await reader.snapshot({ git: true }))
      if (this.disposed) return
      const sig = JSON.stringify({ ...model, at: 0 })
      if (force || sig !== this.sig) {
        this.sig = sig
        this.post({ type: 'robot', model })
      } else {
        this.post({ type: 'fresh', at: model.at })
      }
    } catch (err) {
      this.post({ type: 'error', message: String(err?.message ?? err) })
    } finally {
      this.busy = false
      const again = this.again
      this.again = undefined
      if (again && !this.disposed) this.refresh(again === 'force')
    }
  }

  // A read can finish after the tab closed; a closed tab's webview throws before any promise exists.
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
<link rel="stylesheet" href="${media('robot.css')}">
<title>Claude Robot</title>
</head>
<body class="robot">
<main id="root"><p class="muted">Reading the open tabs…</p></main>
<script nonce="${nonce}" src="${media('robot.js')}"></script>
</body>
</html>`
}

function register(context, options) {
  reader = options?.reader ?? new Reader()
  const item = vscode.window.createStatusBarItem('claudeUsageMeter.robot', vscode.StatusBarAlignment.Right, 998)
  item.name = 'Claude Robot'
  item.command = 'claudeUsageMeter.showRobot'
  let painting = false
  const paint = async () => {
    if (painting) return
    if (!vscode.workspace.getConfiguration('claudeUsageMeter').get('robotItem', true)) {
      item.hide()
      return
    }
    painting = true
    try {
      const s = statusText(buildRobot(await reader.snapshot({ git: false })))
      item.text = s.text
      item.tooltip = s.tooltip
      item.backgroundColor = s.level === 'act' ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined
      item.show()
    } catch {
      item.hide()
    } finally {
      painting = false
    }
  }
  const timer = setInterval(paint, ITEM_TICK)
  paint()
  context.subscriptions.push(
    item,
    vscode.workspace.onDidChangeConfiguration(e => e.affectsConfiguration('claudeUsageMeter.robotItem') && paint()),
    vscode.commands.registerCommand('claudeUsageMeter.showRobot', () => RobotPanel.show(context)),
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      deserializeWebviewPanel: async panel => RobotPanel.revive(panel, context),
    }),
    { dispose: () => clearInterval(timer) },
    { dispose: () => current?.panel.dispose() },
  )
}

module.exports = { register }
