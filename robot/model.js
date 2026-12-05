// The Robot tab's model: every open Claude Code session on this computer and
// the repositories they work in, reduced to what needs a decision. Pure: no
// disk, no process, no clock of its own (sources.js reads, this file decides).
'use strict'

// Where a context gets long. Measured, not guessed: over 461 sessions in the 30
// days to 5 Dec 2026 the peak context was 275k tokens at the median, 389k at the
// 75th percentile and 543k at the 90th. So amber means "longer than a usual
// session" and red "hand over to a new tab". The gauge is full at the red mark,
// not at the model's window, so its length reads as "how close to handing over".
const CTX_WARN = 300_000
const CTX_HIGH = 500_000
// More staged files than this is rarely meant (a build folder, a frames folder).
const BIG_STAGE = 500
const MAX_NEEDS = 5
const TRUNK = new Set(['main', 'master'])
const ORDER = { waiting: 0, busy: 1, idle: 2 }
// Why a tab waits: Claude Code's `waitingFor` word, read from its own code (build 2.1.336) and, for
// `input needed`, seen live on 5 Dec 2026. Exact words only. Any other word (the program has more, from
// terminal sessions) keeps the plain line, and the word itself is never shown.
const WHY = {
  'permission prompt': { short: 'permission prompt', hint: 'A permission prompt is open in this tab: Claude Code waits for you to allow or deny.' },
  'input needed': { short: 'question', hint: 'This tab asks you a question and waits for your answer.' },
}
const WAITING_HINT = 'Claude Code marks this tab as waiting. That usually means a permission prompt or a question is open in it.'

const kTokens = n => `${Math.round(n / 1000)}k`
const count = n => n.toLocaleString('en-US')
const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`

function ctxLevel(ctx) {
  if (typeof ctx !== 'number' || !(ctx >= 0)) return 'none'
  return ctx >= CTX_HIGH ? 'bad' : ctx >= CTX_WARN ? 'warn' : 'ok'
}

/** `claude-opus-5-5` reads `Opus 5.5`; a date suffix and anything unknown is dropped. */
function modelLabel(id) {
  const parts = String(id || '').toLowerCase().replace(/^claude-/, '').split('-')
  const family = parts.find(p => /^[a-z]+$/.test(p))
  if (!family) return ''
  const version = parts.filter(p => /^\d{1,2}$/.test(p)).join('.')
  return `${family[0].toUpperCase()}${family.slice(1)}${version ? ` ${version}` : ''}`
}

function tabRow(t, branches) {
  const ctx = typeof t.ctx === 'number' && t.ctx >= 0 ? t.ctx : null
  const status = t.status === 'busy' || t.status === 'waiting' ? t.status : 'idle'
  const why = status === 'waiting' && typeof t.waitingFor === 'string' && Object.hasOwn(WHY, t.waitingFor) ? t.waitingFor : ''
  return {
    id: String(t.id ?? ''),
    title: String(t.title || t.name || 'Untitled tab').slice(0, 90),
    repo: String(t.repo ?? ''),
    branch: branches.get(t.root) ?? '',
    status,
    // 'permission prompt', 'question' or '' (not known).
    why: why ? WHY[why].short : '',
    whyHint: why ? WHY[why].hint : '',
    ctx,
    level: ctxLevel(ctx),
    // Share of the hand-over mark, 0..1: what the gauge draws.
    fill: ctx === null ? 0 : Math.min(1, ctx / CTX_HIGH),
    model: modelLabel(t.model),
    last: Number(t.last) || 0,
  }
}

function repoRow(r) {
  const total = Number(r.total) || 0
  const staged = Math.min(total, Number(r.staged) || 0)
  const fresh = Math.min(total - staged, Number(r.fresh) || 0)
  return {
    label: String(r.label ?? ''),
    branch: String(r.branch ?? ''),
    ahead: Number(r.ahead) || 0,
    behind: Number(r.behind) || 0,
    total,
    staged,
    fresh,
    // Tracked files changed but not staged.
    changed: total - staged - fresh,
    share: total ? staged / total : 0,
    error: r.error ? String(r.error).slice(0, 120) : '',
  }
}

/**
 * tabs:  [{ id, name, title, repo, root, status, waitingFor, ctx, model, last }]
 * repos: [{ root, label, branch, ahead, behind, total, staged, fresh, error }]
 */
function buildRobot({ tabs = [], repos = [], errors = [], now = Date.now() } = {}) {
  const branches = new Map(repos.filter(r => r.root && !r.error).map(r => [r.root, String(r.branch ?? '')]))
  const tabRows = tabs.map(t => tabRow(t, branches))
  tabRows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || (b.ctx ?? -1) - (a.ctx ?? -1) || b.last - a.last)
  const repoRows = repos.map(repoRow).sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))

  // Most serious first: what waits for a person, then what is easy to regret, then what only wants a look.
  const needs = []
  const add = (level, text, hint) => needs.push({ level, text, hint })
  for (const t of tabRows) {
    if (t.status === 'waiting') add('act', `Waiting${t.why ? ` (${t.why})` : ''}: ${t.title}`, t.whyHint || WAITING_HINT)
  }
  for (const r of repoRows) {
    if (!r.error && r.staged > BIG_STAGE && TRUNK.has(r.branch)) {
      add('act', `${r.label}: ${plural(r.staged, 'file')} staged on ${r.branch}`, `More than ${BIG_STAGE} staged files is rarely meant, and this branch is the trunk.`)
    }
  }
  for (const t of tabRows) {
    if (t.level === 'bad') add('act', `Tab almost full (${kTokens(t.ctx)}): ${t.title}`, `From ${kTokens(CTX_HIGH)} tokens on, hand over to a new tab.`)
  }
  for (const r of repoRows) {
    if (!r.error && r.staged > BIG_STAGE && !TRUNK.has(r.branch)) add('look', `${r.label}: ${plural(r.staged, 'file')} staged`, `More than ${BIG_STAGE} staged files is rarely meant.`)
  }
  for (const r of repoRows) {
    if (r.error) add('look', `${r.label}: git failed (${r.error})`, 'git status could not read this folder.')
  }
  for (const e of errors) add('look', `Reader: ${String(e).slice(0, 120)}`, 'Part of the data could not be read.')

  const withCtx = tabRows.filter(t => t.ctx !== null)
  const fullest = withCtx.length ? withCtx.reduce((a, b) => (b.ctx > a.ctx ? b : a)) : null
  const dirty = repoRows.filter(r => r.total > 0)
  return {
    at: now,
    marks: { warn: CTX_WARN, high: CTX_HIGH },
    needs: needs.slice(0, MAX_NEEDS),
    needsTotal: needs.length,
    acts: needs.filter(n => n.level === 'act').length,
    numbers: {
      open: tabRows.length,
      working: tabRows.filter(t => t.status === 'busy').length,
      waiting: tabRows.filter(t => t.status === 'waiting').length,
      fullest: fullest ? { ctx: fullest.ctx, title: fullest.title, level: fullest.level } : null,
      files: dirty.reduce((n, r) => n + r.total, 0),
      staged: dirty.reduce((n, r) => n + r.staged, 0),
      dirtyRepos: dirty.length,
    },
    tabs: tabRows,
    repos: repoRows,
  }
}

/** The status bar item: `$(hubot) 2/10`, with a bell when a tab waits or something else wants action. */
function statusText(model) {
  const n = model.numbers
  const text = `$(hubot) ${n.working}/${n.open}${model.acts ? ` $(bell) ${model.acts}` : ''}`
  const lines = [`Claude tabs: ${n.working} working, ${n.waiting} waiting, ${n.open} open`]
  if (n.fullest) lines.push(`Fullest tab: ${kTokens(n.fullest.ctx)} tokens (${n.fullest.title})`)
  for (const need of model.needs) lines.push(`${need.level === 'act' ? '●' : '▲'} ${need.text}`)
  if (model.needsTotal > model.needs.length) lines.push(`+ ${model.needsTotal - model.needs.length} more`)
  lines.push('Click for the Robot tab')
  return { text, tooltip: lines.join('\n'), level: model.acts ? 'act' : model.needsTotal ? 'look' : 'ok' }
}

module.exports = { BIG_STAGE, CTX_HIGH, CTX_WARN, MAX_NEEDS, buildRobot, ctxLevel, kTokens, modelLabel, statusText }
