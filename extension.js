// Draws Claude plan usage in VS Code's status bar. The usage-meter mod writes
// ~/.claude/usage-meter/latest.json after every turn (5h / 7d from response
// headers, context, cost); the model-scoped weeks such as Fable come only from
// the plan endpoint /usage reads, which this fetches with the signed-in
// session's token. The Claude panel's own footer (beside the model chip) is the
// extension's webview, which no hook reaches. Clicking the item opens the Plan
// Progress tab (plan/), which reads the session transcripts themselves. A second
// item shows the step being worked on, and notifications say when an agent, a
// step or a turn finishes; both follow the monitor (plan/monitor.js).
const vscode = require('vscode')
const fs = require('fs')
const os = require('os')
const path = require('path')
const f = require('./format.js')
const planTab = require('./plan/panel.js')
const robotTab = require('./robot/panel.js')
const officeTab = require('./office/panel.js')
const { Monitor } = require('./plan/monitor.js')
const status = require('./plan/status.js')

const DIR = path.join(os.homedir(), '.claude')
const FILE = path.join(DIR, 'usage-meter', 'latest.json')
const CREDENTIALS = path.join(DIR, '.credentials.json')
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
// /usage caches its reading for five minutes; a turn ending refetches sooner.
const POLL = 5 * f.MINUTE
const MIN_GAP = f.MINUTE

let plan // { at, windows } from the last good fetch
let planError // why the last fetch gave nothing, for the tooltip
let lastFetch = 0
let shown // what the status bar item drew last: the windows it picked and when they were read. The Office tab's wall board shows the same.

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

// The token never leaves this function except in the request to Anthropic.
async function fetchPlan() {
  const now = Date.now()
  if (now - lastFetch < MIN_GAP) return false
  lastFetch = now
  const oauth = readJson(CREDENTIALS)?.claudeAiOauth
  if (!oauth?.accessToken) {
    planError = 'not signed in to a Claude subscription'
    return true
  }
  // Claude Code refreshes it on its next request; the turn's write brings us back.
  if (oauth.expiresAt !== undefined && oauth.expiresAt <= now) {
    planError = 'sign-in token expired; it refreshes on the next Claude turn'
    return true
  }
  try {
    const res = await fetch(USAGE_URL, {
      headers: { Authorization: `Bearer ${oauth.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      planError = `plan usage request answered ${res.status}`
      return true
    }
    const windows = f.planWindows(await res.json())
    if (windows.length > 0) {
      plan = { at: Date.now(), windows }
      planError = undefined
    } else planError = 'plan usage reply had no windows'
  } catch (err) {
    planError = `plan usage request failed (${err?.name ?? 'error'})`
  }
  return true
}

// Hover markdown with codicons and the coloured bars (format.js keeps to the
// span styles VS Code's sanitizer allows).
function hover(lines) {
  const md = new vscode.MarkdownString(lines.join('\n'), true)
  md.supportHtml = true
  return md
}

// What the Plan tab's limits card draws: the same windows, already picked.
function limits() {
  const file = readJson(FILE)
  const windows = f.pickWindows(file, plan)
  if (file === undefined && plan === undefined) return undefined
  return { windows, context: file?.context, cost: file?.cost, planAt: plan?.at, fileAt: file?.at, error: planError }
}

function render(item) {
  const file = readJson(FILE)
  const now = Date.now()
  const windows = f.pickWindows(file, plan)
  shown = file === undefined && plan === undefined ? undefined : { windows, planAt: plan?.at, fileAt: file?.at }
  if (file === undefined && plan === undefined) {
    item.text = '$(dashboard) Claude'
    item.tooltip = hover([
      '**Claude plan usage**',
      '',
      `No reading yet. The usage-meter mod writes one after Claude's first reply.${planError ? `\n\n_${planError}_` : ''}`,
    ])
    item.color = undefined
    item.backgroundColor = undefined
    return
  }
  item.text = `$(dashboard) ${f.statusText(windows, file, now)}`
  const lines = f.tooltipLines(windows, file, plan, now)
  if (planError) lines.push('', `$(warning) _${planError}_`)
  item.tooltip = hover(lines)

  // Quiet until it matters: amber text from 70%, the warning band from 90%, the error band at 100%.
  const worst = f.worstPercent(windows, now)
  item.color = worst >= f.WARN && worst < f.BAD ? new vscode.ThemeColor('charts.yellow') : undefined
  item.backgroundColor =
    worst >= 100
      ? new vscode.ThemeColor('statusBarItem.errorBackground')
      : worst >= f.BAD
        ? new vscode.ThemeColor('statusBarItem.warningBackground')
        : undefined
}

const setting = (key, fallback) => vscode.workspace.getConfiguration('claudeUsageMeter').get(key, fallback)
// How long a notice stays in the status bar line, and the least time between two popups.
const NOTICE_SHOWN = 12_000
const POPUP_GAP = 30_000

// The step item and the notifications, from each new model of the newest session.
function follow(context, monitor) {
  const step = vscode.window.createStatusBarItem('claudeUsageMeter.step', vscode.StatusBarAlignment.Right, 999)
  step.name = 'Claude Plan Step'
  step.command = 'claudeUsageMeter.showPlan'
  let prev
  const draw = model => {
    const s = setting('stepItem', true) ? status.stepItem(model) : undefined
    if (!s) return step.hide()
    step.text = s.text
    step.tooltip = hover(s.tooltip)
    step.show()
  }
  // Notices never pile up. By default they are one line in the status bar that the next
  // one replaces; "popup" shows one popup at a time and sends the rest to that line meanwhile.
  let line
  let popupUntil = 0
  const flash = (text, level) => {
    line?.dispose()
    line = vscode.window.setStatusBarMessage(`${level === 'warning' ? '$(warning)' : '$(bell)'} ${text}`, NOTICE_SHOWN)
  }
  const tell = notices => {
    const style = setting('notify.style', 'statusBar')
    const one = style === 'off' ? undefined : status.summarize(notices.filter(n => setting(`notify.${n.kind}`, true)))
    if (!one) return
    if (style !== 'popup' || Date.now() < popupUntil) return flash(one.text, one.level)
    popupUntil = Date.now() + POPUP_GAP
    const show = one.level === 'warning' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage
    show(one.text, 'Show plan').then(
      pick => {
        popupUntil = 0
        if (pick) vscode.commands.executeCommand('claudeUsageMeter.showPlan')
      },
      () => undefined,
    )
  }
  const sub = monitor.onModel(model => {
    draw(model)
    tell(status.notices(prev, model))
    prev = model
  })
  const cfg = vscode.workspace.onDidChangeConfiguration(e => e.affectsConfiguration('claudeUsageMeter') && draw(monitor.model))
  context.subscriptions.push(step, sub, cfg, { dispose: () => line?.dispose() })
}

function activate(context) {
  const out = vscode.window.createOutputChannel('Claude Usage Meter')
  const monitor = new Monitor({
    folders: () => (vscode.workspace.workspaceFolders ?? []).map(w => w.uri.fsPath),
    log: line => {
      // A line can arrive while the window closes, after the channel is gone: dropped, never thrown.
      try {
        out.appendLine(`[${new Date().toLocaleTimeString()}] ${line}`)
      } catch {}
    },
  })
  context.subscriptions.push({ dispose: () => monitor.dispose() }, out)

  // The Robot tab (robot/) and the Office tab (office/) stand alone: each has its own reader and status bar
  // item. A fault in one never stops the meter or the other.
  for (const [name, tab, options] of [['Robot', robotTab], ['Office', officeTab, { limits: () => f.wallBoard(shown) }]]) {
    try {
      tab.register(context, options)
    } catch (err) {
      try {
        out.appendLine(`${name} tab not started: ${err?.message ?? err}`)
      } catch {}
    }
  }

  const item = vscode.window.createStatusBarItem('claudeUsageMeter', vscode.StatusBarAlignment.Right, 1000)
  item.name = 'Claude Usage'
  item.command = 'claudeUsageMeter.showPlan'
  planTab.register(context, monitor, limits)
  follow(context, monitor)
  monitor.start()
  render(item)
  item.show()

  const redraw = () => {
    render(item)
    planTab.limitsChanged()
  }
  const refresh = () =>
    fetchPlan()
      .then(fetched => fetched && redraw())
      .catch(() => undefined)
  const onTurn = () => {
    redraw()
    refresh()
  }
  fs.watchFile(FILE, { interval: 2000 }, onTurn)
  refresh()
  // Keeps the reset countdown and "updated" age current between writes.
  const timer = setInterval(redraw, 30_000)
  const poll = setInterval(refresh, POLL)
  context.subscriptions.push(item, {
    dispose: () => {
      clearInterval(timer)
      clearInterval(poll)
      fs.unwatchFile(FILE, onTurn)
    },
  })
}

function deactivate() {}

module.exports = { activate, deactivate }
