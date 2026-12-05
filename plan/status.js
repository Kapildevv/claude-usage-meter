// The status-bar step item and the notifications, as pure functions of the
// Plan model, so node --test covers them (status.test.js).
'use strict'
const { bar } = require('../format.js')

const short = (s, n) => {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

function fmt(n) {
  n = n || 0
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`
  return String(n)
}

// Every agent the model knows, workflow agents included, by id.
function allAgents(m) {
  const out = new Map()
  for (const a of m?.agents ?? []) out.set(a.id, a)
  for (const w of m?.workflows ?? []) for (const p of w.phases) for (const a of p.agents) if (a.id) out.set(a.id, { ...a, workflow: w.name })
  return out
}

const running = m => [...allAgents(m).values()].filter(a => a.state === 'running')

// The step being worked on: a checklist's running (or next) step, else the newest progress-note step.
function currentStep(m) {
  const p = m?.plan
  if (p) {
    const i = p.steps.findIndex(s => s.state === 'running' || s.state === 'next')
    if (i >= 0) return { position: `${i + 1}/${p.total}`, text: p.steps[i].text, group: p.steps[i].group }
    return { position: `${p.done}/${p.total}`, text: undefined }
  }
  const a = m?.autoSteps
  if (a?.total) {
    const s = a.steps[a.total - 1]
    return { position: `#${a.total}`, text: s.text, group: s.group }
  }
  return undefined
}

// Markdown and codicon syntax in a transcript string would render in the hover: escape it.
const md = s => String(s).replace(/([\\`*_{}[\]()#+\-.!|<>$])/g, '\\$1')

/**
 * { text, tooltip: markdown lines } for the step item; undefined hides it.
 * The item is a glyph and a count: a spinner while working, a tick while
 * waiting for you; the plan position and running agents beside it. The step's
 * words live in the hover, where they have room.
 */
function stepItem(m) {
  if (!m || m.state === 'stopped') return undefined
  const agents = running(m)
  const step = currentStep(m)
  const p = m.plan
  const parts = []
  if (p) parts.push(`${m.state === 'working' && step ? step.position : `${p.done}/${p.total}`}`)
  if (agents.length) parts.push(`${agents.length} agent${agents.length > 1 ? 's' : ''}`)
  const icon = m.state === 'working' ? '$(loading~spin)' : '$(check)'
  const text = parts.length ? `${icon} ${parts.join(' · ')}` : icon

  const tooltip = [`**${md(short(m.title, 80))}**`, '']
  tooltip.push(m.state === 'working' ? '$(loading~spin) Working' : '$(check) Waiting for you')
  if (p) {
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0
    tooltip.push('', `${bar(pct)} &nbsp;**${p.done} of ${p.total}** steps · ${md(p.path.split(/[\\/]/).pop())}`)
  }
  if (step?.text) tooltip.push('', `**${p ? `Step ${step.position}` : 'Latest step'}:** ${md(short(step.text, 100))}`)
  if (agents.length) {
    tooltip.push('', `**Agents running (${agents.length})**`, '')
    for (const a of agents.slice(0, 6)) tooltip.push(`- ${md(short(a.label, 60))}${a.type && a.type !== a.label ? ` · _${md(a.type)}_` : ''}`)
    if (agents.length > 6) tooltip.push(`- _+${agents.length - 6} more_`)
  }
  tooltip.push('', '_Click for the Plan tab._')
  return { text, tooltip }
}

const KINDS = ['agentFinished', 'agentFailed', 'turnEnded', 'stepDone']

/**
 * What changed between two models of the same session that is worth a
 * notification. A first model, or a different session, says nothing: only
 * what happened while the editor was watching. Progress-note steps never
 * notify (one per note would be noise); checklist ticks do.
 */
function notices(prev, next) {
  if (!prev || !next || prev.sessionId !== next.sessionId) return []
  const out = []
  const before = allAgents(prev)
  for (const [id, a] of allAgents(next)) {
    const was = before.get(id)
    // New since the last look and already over: it ran between two reads.
    const fresh = !was && a.endedAt !== undefined && a.endedAt > (prev.lastActivity ?? 0)
    if (!(was && was.state === 'running') && !fresh) continue
    const name = `${short(a.label, 60)}${a.type && a.type !== a.label ? ` (${a.type})` : ''}`
    if (a.state === 'done') out.push({ kind: 'agentFinished', level: 'info', text: `Agent finished: ${name}${a.tokens?.fresh ? ` · ${fmt(a.tokens.fresh)} tokens` : ''}` })
    else if (a.state === 'failed') out.push({ kind: 'agentFailed', level: 'warning', text: `Agent failed: ${name}` })
  }
  if (prev.state === 'working' && next.state === 'idle') {
    const turn = next.turns[next.turns.length - 1]
    out.push({ kind: 'turnEnded', level: 'info', text: `Claude finished${turn ? `: ${short(turn.text, 80)}` : ''}${turn?.tokens?.fresh ? ` · ${fmt(turn.tokens.fresh)} tokens` : ''}` })
  }
  if (prev.plan && next.plan && prev.plan.path === next.plan.path) {
    const doneBefore = new Set(prev.plan.steps.filter(s => s.state === 'done').map(s => `${s.group}|${s.text}`))
    for (const s of next.plan.steps) {
      if (s.state === 'done' && !doneBefore.has(`${s.group}|${s.text}`)) {
        out.push({ kind: 'stepDone', level: 'info', text: `Step done (${next.plan.done}/${next.plan.total}): ${short(s.text, 80)}` })
      }
    }
  }
  return out
}

/**
 * One line for everything one update brought, so it never arrives as a pile:
 * a single event keeps its own words; several become counts, failures first.
 * Returns undefined for none.
 */
function summarize(list) {
  if (!list || !list.length) return undefined
  const level = list.some(n => n.level === 'warning') ? 'warning' : 'info'
  if (list.length === 1) return { level, text: list[0].text }
  const of = kind => list.filter(n => n.kind === kind)
  const failed = of('agentFailed')
  const finished = of('agentFinished')
  const steps = of('stepDone')
  const parts = []
  if (failed.length) parts.push(failed.length === 1 ? failed[0].text : `${failed.length} agents failed`)
  if (finished.length) parts.push(finished.length === 1 ? finished[0].text : `${finished.length} agents finished`)
  if (steps.length === 1) parts.push(steps[0].text)
  else if (steps.length) {
    const progress = /\((\d+\/\d+)\)/.exec(steps[steps.length - 1].text)?.[1]
    parts.push(`${steps.length} steps done${progress ? ` (${progress})` : ''}`)
  }
  if (of('turnEnded').length) parts.push('Claude finished')
  return { level, text: parts.join(' · ') }
}

module.exports = { KINDS, currentStep, notices, stepItem, summarize }
