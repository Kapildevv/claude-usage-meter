// "Export report": the Plan tab's view of one session as markdown. Pure, so
// node --test covers it (report.test.js); panel.js asks where to save it.
'use strict'

function fmt(n) {
  n = n || 0
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : n >= 1e7 ? 1 : 2)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`
  return String(n)
}
const full = n => (n || 0).toLocaleString('en-US')
const pct = b => (b >= 9.95 ? String(Math.round(b)) : b.toFixed(1))
const burn = t => (t?.burn >= 0.05 ? ` · +${pct(t.burn)}% 5h` : '')
const iso = t => (t ? new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '')
// Table cells: one line, and a pipe that cannot end the cell early.
const cell = s => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
const dur = ms => {
  if (!ms || ms < 0) return ''
  const m = Math.round(ms / 60_000)
  return m < 60 ? `${Math.max(1, m)}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
}

function table(head, rows) {
  if (rows.length === 0) return []
  return [`| ${head.join(' | ')} |`, `|${head.map(() => ' --- ').join('|')}|`, ...rows.map(r => `| ${r.map(cell).join(' | ')} |`), '']
}

function toMarkdown(m) {
  const out = [`# ${cell(m.title || m.sessionId)}`, '']
  const state = { working: 'working', idle: 'idle', stopped: 'stopped' }[m.state] ?? m.state
  out.push(
    `Session \`${m.sessionId}\` · ${state}${m.model ? ` · ${m.model}` : ''}${m.version ? ` · Claude Code ${m.version}` : ''} · from ${iso(m.startedAt)} to ${iso(m.lastActivity)}`,
    '',
  )
  for (const w of m.warnings ?? []) out.push(`> **Warning:** ${w}`, '')

  const t = m.totals
  out.push('## Totals', '')
  out.push(
    ...table(
      ['Figure', 'Value'],
      [
        ['New tokens (input + cache writes + output)', full(t.fresh)],
        ['Cached context re-read', full(t.cacheRead)],
        ['Output tokens', full(t.output)],
        ['Model requests', `${full(t.requests)} (main ${full(m.mainTokens.requests)}, sub-agents ${full(m.agentTokens.requests)})`],
        ...(m.contextNow ? [['Context now', full(m.contextNow)]] : []),
        ...(m.reported?.usd !== undefined ? [[m.reported.stale ? 'Cost at last exit (API prices)' : 'Cost (API prices)', `$${m.reported.usd.toFixed(2)}`]] : []),
        ...(m.limits?.readings ? [['5h plan window, this session', `+${pct(m.limits.sessionInWindow)}% (window now at ${m.limits.now}%)`]] : []),
      ],
    ),
  )

  if (m.plan) {
    const p = m.plan
    out.push(`## Plan: ${p.done}/${p.total} steps`, '', `From \`${p.path}\`.`, '')
    let group
    for (const s of p.steps) {
      if (s.group && s.group !== group) {
        group = s.group
        // The blank line first: a bold line right after a list item would join that item.
        out.push('', `**${cell(group)}**`, '')
      }
      out.push(`- [${s.state === 'done' ? 'x' : ' '}] ${cell(s.text)}${s.state === 'running' ? ' (in progress)' : ''}${s.tokens ? ` · ${fmt(s.tokens.fresh)} tokens${burn(s.tokens)}` : ''}`)
    }
    out.push('')
  } else if (m.autoSteps?.total) {
    out.push(`## Steps: ${m.autoSteps.total}, from Claude's progress notes`, '')
    let group
    m.autoSteps.steps.forEach((s, i) => {
      if (s.group !== group) {
        group = s.group
        out.push('', `**${cell(group)}**`, '')
      }
      out.push(`${i + 1}. ${cell(s.text)}${s.kind === 'note' && s.activity ? ` (${s.activity.toLowerCase()})` : ''} · ${fmt(s.tokens.fresh)} tokens${burn(s.tokens)}`)
    })
    out.push('')
  }

  const agents = [...(m.agents ?? []), ...(m.workflows ?? []).flatMap(w => w.phases.flatMap(p => p.agents.map(a => ({ ...a, label: `${w.name} · ${a.label}` }))))]
  if (agents.length) {
    out.push(`## Agents: ${agents.length}`, '')
    if (m.timeline?.over?.length) out.push(`> **${m.timeline.peak} agents ran at once**, over the limit of ${m.timeline.limit} in flight.`, '')
    out.push(
      ...table(
        ['Agent', 'Type', 'Model', 'State', 'Took', 'New tokens'],
        agents.map(a => [a.label, a.type, a.model, a.state, a.startedAt && a.endedAt ? dur(a.endedAt - a.startedAt) : '', `${fmt(a.tokens?.fresh)}${burn(a.tokens)}`]),
      ),
    )
  }

  if (m.turns.length) {
    out.push(`## Prompts: ${m.turns.length}`, '')
    m.turns.forEach((x, i) => out.push(`${i + 1}. ${cell(x.text)} · ${fmt(x.tokens.fresh)} new, ${fmt(x.tokens.cacheRead)} re-read${burn(x.tokens)}`))
    out.push('')
  }

  const s = m.sources
  out.push('## Plugins & skills', '')
  if (s.unusedNames.length) out.push(`${s.unusedNames.length} loaded but not used (${s.unusedNames.join(', ')}): ≈${fmt(s.unusedPerRequest)} tokens per main-thread request, ≈${fmt(s.unusedResent)} re-sent in all.`, '')
  const n = s.across?.sessions > 1 ? s.across.sessions : 0
  out.push(
    ...table(
      ['Source', 'Status', ...(n ? [`Last ${n} sessions`] : []), 'Per request ≈', 'Re-sent ≈', 'Uses', 'Switch off'],
      s.rows.map(r => [
        r.label,
        r.verdict,
        ...(n ? [r.across ? `unused ${r.across.unused}/${n}, ≈${fmt(r.across.resent)}` : ''] : []),
        fmt(r.perRequest),
        fmt(r.resent),
        r.uses ? full(r.uses) : '',
        r.route ? `\`${r.route.command}\` then /reload-plugins` : '',
      ]),
    ),
  )
  out.push(
    m.calibration?.measured
      ? `≈ figures use this session's ${m.calibration.charsPerToken} characters per token, measured from its first request.`
      : '≈ figures use 4 characters per token.',
    '',
  )
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}

module.exports = { toMarkdown }
