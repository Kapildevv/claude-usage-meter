// The Plan Progress editor tab: refreshes when the monitor sees the project's
// session files move (a folder watch, not a poll) while the tab is visible, and
// posts the model to the webview, which draws it (media/plan.js). The reading
// and building run in the monitor's worker thread.
'use strict'
const vscode = require('vscode')
const crypto = require('crypto')
const path = require('path')
const { findAgentFile, listSessions, liveSessions } = require('./sources.js')
const { toMarkdown } = require('./report.js')

const VIEW_TYPE = 'claudePlanProgress'
const TICK = 5000
// Running timers and "working → stopped" need a redraw now and then even when no file moved.
const FORCE_EVERY = 30_000

let current
// The status bar's plan windows, context and cost (extension.js); the tab draws them on top.
let getLimits = () => undefined

function folders() {
  return (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath)
}

class PlanPanel {
  static show(context, monitor) {
    if (current) {
      current.panel.reveal(undefined, false)
      return
    }
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'Claude Plan', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, PlanPanel.options(context))
    current = new PlanPanel(panel, context, monitor)
  }

  static revive(panel, context, monitor, state) {
    panel.webview.options = PlanPanel.options(context)
    current = new PlanPanel(panel, context, monitor, state)
  }

  static options(context) {
    return { enableScripts: true, retainContextWhenHidden: false, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')] }
  }

  constructor(panel, context, monitor, state) {
    this.panel = panel
    this.monitor = monitor
    this.choice = state?.choice ?? 'latest'
    this.planPath = state?.planPath
    // A session picked from "Live now", in any project; the dropdown's choice applies otherwise.
    this.pinned = typeof state?.pinned === 'string' && state.pinned.endsWith('.jsonl') ? state.pinned : undefined
    this.signature = undefined
    this.lastPost = 0
    const icon = name => vscode.Uri.joinPath(context.extensionUri, 'media', name)
    panel.iconPath = { light: icon('tab-light.svg'), dark: icon('tab-dark.svg') }
    panel.webview.html = html(panel.webview, context.extensionUri)
    this.disposables = [
      panel.webview.onDidReceiveMessage(m => this.onMessage(m)),
      panel.onDidChangeViewState(() => this.visible && this.refresh(true)),
      panel.onDidDispose(() => this.dispose()),
      monitor.onChange(() => this.visible && this.refresh(false)),
    ]
    // A slow tick: forced redraws for the timers, and a poll only if the folder watch failed.
    this.timer = setInterval(() => {
      if (!this.visible) return
      const force = Date.now() - this.lastPost > FORCE_EVERY
      if (force || !this.monitor.watching) this.refresh(force)
      else this.postLive()
    }, TICK)
  }

  // The one place that asks: a closed tab throws "Webview is disposed" even for this.
  get visible() {
    return !this.disposed && this.panel.visible
  }

  // Sessions moving in any project in the last 15 minutes: stats and one cached tail read each.
  postLive() {
    try {
      this.live = liveSessions().map(s => ({ file: s.file, id: s.id, title: s.title, project: s.project, state: s.state, mtime: s.mtime }))
    } catch {
      return
    }
    const sig = `${this.file}|${this.live.map(s => `${s.file}:${s.state}`).join('|')}`
    if (sig === this.liveSig) return
    this.liveSig = sig
    this.post({ type: 'live', live: this.live, current: this.file })
  }

  // The limits card, sent only when what it shows moved.
  postLimits(force) {
    const limits = getLimits()
    const sig = JSON.stringify(limits ?? null)
    if (!force && sig === this.limitsSig) return
    this.limitsSig = sig
    this.post({ type: 'limits', limits })
  }

  onMessage(m) {
    if (m?.type === 'ready') {
      this.liveSig = undefined
      this.postLimits(true)
      this.refresh(true)
    } else if (m?.type === 'pickSession' && typeof m.id === 'string') {
      if (m.id !== 'pinned') {
        this.choice = m.id
        this.pinned = undefined
      }
      this.planPath = undefined
      this.refresh(true)
    } else if (m?.type === 'pickLive' && typeof m.file === 'string' && this.live?.some(s => s.file === m.file)) {
      // Only a file from the list this panel built itself.
      this.pinned = m.file
      this.planPath = undefined
      this.refresh(true)
    } else if (m?.type === 'pickPlan' && typeof m.path === 'string') {
      this.planPath = m.path
      this.refresh(true)
    } else if (m?.type === 'copyRoute' && typeof m.command === 'string' && /^\/route [a-z0-9-]+$/.test(m.command)) {
      // The tab never switches plugins: it hands over the command for the person to run.
      vscode.env.clipboard.writeText(m.command).then(
        () => vscode.window.showInformationMessage(`Copied "${m.command}". Paste it into Claude Code, then type /reload-plugins.`),
        () => undefined,
      )
    } else if (m?.type === 'agentDetail' && typeof m.id === 'string' && this.file) {
      this.monitor
        .request('agentDetail', { sessionFile: this.file, agentId: m.id })
        .then(detail => this.post({ type: 'agentDetail', id: m.id, detail: detail ?? { missing: true } }))
        .catch(err => this.post({ type: 'agentDetail', id: m.id, detail: { error: String(err?.message ?? err) } }))
    } else if (m?.type === 'openTranscript' && typeof m.id === 'string' && this.file) {
      // Resolved here from the id, never a path from the webview.
      const file = findAgentFile(this.file, m.id)
      if (file) vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true, viewColumn: vscode.ViewColumn.One }).then(undefined, () => undefined)
    } else if (m?.type === 'export' && this.lastModel) {
      const model = this.lastModel
      const folder = folders()[0]
      const name = `claude-session-${model.sessionId.slice(0, 8)}.md`
      vscode.window
        .showSaveDialog({ defaultUri: folder ? vscode.Uri.file(path.join(folder, name)) : undefined, filters: { Markdown: ['md'] }, saveLabel: 'Export report' })
        .then(uri => {
          if (!uri) return undefined
          return vscode.workspace.fs.writeFile(uri, Buffer.from(toMarkdown(model), 'utf8')).then(() => vscode.window.showTextDocument(uri, { preview: true, viewColumn: vscode.ViewColumn.One }))
        })
        .then(undefined, err => vscode.window.showErrorMessage(`Could not export the report: ${err?.message ?? err}`))
    } else if (m?.type === 'openFile' && typeof m.path === 'string' && /\.md$/i.test(m.path)) {
      // Only plan files the session itself wrote reach here; they open read-write like any file.
      vscode.window.showTextDocument(vscode.Uri.file(m.path), { preview: true, viewColumn: vscode.ViewColumn.One }).then(undefined, () => undefined)
    }
  }

  async refresh(force) {
    // One build at a time; a request that lands meanwhile runs once it is done.
    if (this.busy) {
      this.again = this.again || (force ? 'force' : 'soft')
      return
    }
    this.busy = true
    try {
      const projectDir = this.monitor.projectDir()
      const sessions = listSessions(projectDir)
      const session = this.pinned
        ? { id: path.basename(this.pinned, '.jsonl'), file: this.pinned }
        : this.choice === 'latest'
          ? sessions[0]
          : sessions.find(s => s.id === this.choice) ?? sessions[0]
      if (!session) {
        this.post({ type: 'empty', reason: projectDir ? 'No Claude Code sessions in this workspace yet.' : 'No Claude Code projects found under ~/.claude/projects.' })
        return
      }
      session.workspace = folders()[0]
      const same = session.file === this.file && this.planPath === this.shownPlan
      const res = await this.monitor.build(session, this.planPath, same ? this.signature : undefined, force)
      if (this.disposed) return
      this.file = session.file
      this.shownPlan = this.planPath
      this.signature = res.signature
      if (!res.model) return
      this.lastPost = Date.now()
      this.lastModel = res.model
      this.post({
        type: 'model',
        model: res.model,
        choice: this.pinned ? 'pinned' : this.choice,
        sessions: sessions.map(s => ({ id: s.id, title: s.title ?? s.id.slice(0, 8), mtime: s.mtime })),
        state: { choice: this.choice, planPath: this.planPath, pinned: this.pinned },
      })
      this.postLive()
    } catch (err) {
      this.post({ type: 'error', message: String(err?.message ?? err) })
    } finally {
      this.busy = false
      const again = this.again
      this.again = undefined
      if (again && !this.disposed) this.refresh(again === 'force')
    }
  }

  // A refresh can finish after the tab closed; reaching a closed tab's webview throws
  // "Webview is disposed" before any promise exists, so the guard and the try both matter.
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
<title>Claude Plan</title>
</head>
<body>
<main id="root"><p class="muted">Reading the session…</p></main>
<script nonce="${nonce}" src="${media('plan.js')}"></script>
</body>
</html>`
}

function register(context, monitor, limits) {
  if (typeof limits === 'function') getLimits = limits
  context.subscriptions.push(
    vscode.commands.registerCommand('claudeUsageMeter.showPlan', () => PlanPanel.show(context, monitor)),
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      deserializeWebviewPanel: async (panel, state) => PlanPanel.revive(panel, context, monitor, state),
    }),
    { dispose: () => current?.panel.dispose() },
  )
}

// The status bar moved: the open tab's limits card follows.
function limitsChanged() {
  if (current?.visible) current.postLimits(false)
}

module.exports = { register, limitsChanged }
