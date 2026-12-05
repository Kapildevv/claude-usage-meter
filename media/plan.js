// Draws the Plan Progress model the extension posts. Every string from the
// transcript goes in through textContent, never as HTML.
;(function () {
  const vscode = acquireVsCodeApi()
  const root = document.getElementById('root')
  const saved = vscode.getState() || {}
  const closed = new Set(saved.closed || ['turns-earlier'])
  const opened = new Set(saved.opened || [])
  // One tab of detail at a time: the page used to stack every section.
  let tab = saved.view || 'turns'
  let last
  // The live-sessions list arrives on its own, more often than the model.
  let lastLive
  let lastLiveCurrent
  // The status bar's plan windows, context and cost, posted by the extension.
  let lastLimits

  function persist() {
    vscode.setState(Object.assign({}, last && last.state, { closed: [...closed], opened: [...opened], view: tab }))
  }

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    for (const k of kids) if (k !== undefined && k !== null && k !== false) e.append(k instanceof Node ? k : String(k))
    return e
  }

  function fmt(n) {
    n = n || 0
    if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`
    if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : n >= 1e7 ? 1 : 2)}M`
    if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`
    return String(n)
  }
  const full = n => (n || 0).toLocaleString()

  function ago(t) {
    if (!t) return ''
    const s = Math.max(0, Math.round((Date.now() - t) / 1000))
    if (s < 60) return `${s}s ago`
    if (s < 3600) return `${Math.round(s / 60)}m ago`
    if (s < 86400) return `${Math.round(s / 3600)}h ago`
    return `${Math.round(s / 86400)}d ago`
  }

  function dur(ms) {
    if (!ms || ms < 0) return ''
    const s = Math.round(ms / 1000)
    if (s < 60) return `${s}s`
    const m = Math.round(s / 60)
    return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
  }

  const ICON = { done: '✓', failed: '✕', stopped: '■', pending: '○', next: '›', unknown: '?' }
  function stateIcon(state) {
    const s = el('span', `state ${state}`)
    if (state === 'running') s.append(el('span', 'spinner'))
    else s.textContent = ICON[state] || '•'
    s.title = state === 'next' ? 'next up (session idle)' : state
    return s
  }

  // Percent of the 5h plan window: one decimal while small.
  const pct = b => (b >= 9.95 ? String(Math.round(b)) : b.toFixed(1))

  function tokens(t, showReread) {
    if (!t) return el('span', 'tok muted', '—')
    const c = el('span', 'tok', fmt(t.fresh))
    if (showReread && t.cacheRead) c.append(' ', el('small', null, `+${fmt(t.cacheRead)} re-read`))
    if (t.burn >= 0.05) c.append(' ', el('small', 'burn', `+${pct(t.burn)}% 5h`))
    c.title = [
      `new ${full(t.fresh)} = input ${full(t.input)} + cache write ${full(t.cacheWrite)} + output ${full(t.output)}`,
      `cached context re-read ${full(t.cacheRead)}`,
      `all processed ${full(t.total)} over ${full(t.requests)} requests`,
      t.burn >= 0.05 ? `≈${pct(t.burn)}% of the 5h plan window (readings come once per turn and are spread over its requests by tokens)` : null,
    ]
      .filter(Boolean)
      .join('\n')
    return c
  }

  // Agent chips beside a step or prompt. The main thread's share is the row's own
  // figure on the right already, so only sub-agents get a chip.
  function who(list, limit = 4) {
    list = (list || []).filter(a => a.name !== 'main')
    if (!list.length) return undefined
    const box = el('span', null)
    list.slice(0, limit).forEach((a, i) => {
      if (i) box.append(' ')
      const name = a.name === 'main' ? `main${a.model ? ` · ${a.model}` : ''}` : a.name
      const c = el('span', a.name === 'main' ? 'chip ghost' : 'chip', `${name} ${fmt(a.fresh)}`)
      c.title = `${name}: ${full(a.fresh)} new tokens (${full(a.total)} with cached re-reads)`
      box.append(c)
    })
    if (list.length > limit) box.append(' ', el('span', 'muted', `+${list.length - limit} more`))
    return box
  }

  // A block inside a tab: a small heading with its count, then the body. The tab
  // bar names the tab, so a block that fills its tab alone goes without a heading.
  function section(id, title, count, ...body) {
    const d = el('section', `block ${id}`)
    if (title) {
      const h = el('h3', null, el('span', null, title))
      if (count !== undefined) h.append(el('span', 'count', count))
      d.append(h)
    }
    d.append(...body.filter(Boolean))
    return d
  }

  function row(state, title, meta, right, extraCls, hover) {
    const r = el('div', `row ${state}${extraCls ? ` ${extraCls}` : ''}`)
    const t = el('div', 'title', title)
    if (hover) t.title = hover
    const main = el('div', 'main', t)
    if (meta && meta.childNodes.length) main.append(meta)
    r.append(stateIcon(state), main, el('div', 'right', right || ''))
    return r
  }

  function meta(...parts) {
    const m = el('div', 'meta')
    for (const p of parts) if (p !== undefined && p !== null && p !== '' && p !== false) m.append(p instanceof Node ? p : el('span', null, p))
    return m
  }

  // ---- header -----------------------------------------------------------

  // Sessions that moved in the last 15 minutes, any project; click one to show it.
  function liveStrip(current) {
    const live = lastLive || []
    if (live.length < 2 && (!live.length || live[0].file === current)) return undefined
    const strip = el('div', 'live', el('span', 'muted', 'Live now:'))
    for (const s of live) {
      const chip = el('button', `livechip ${s.state}${s.file === current ? ' current' : ''}`)
      chip.append(s.state === 'working' ? el('span', 'spinner') : el('span', 'state-dot'), `${s.project} · ${s.title}`)
      chip.title = `${s.title}\n${s.project} · ${s.state} · moved ${ago(s.mtime)}${s.file === current ? '\nShown now' : '\nClick to show it here'}`
      if (s.file !== current) chip.addEventListener('click', () => vscode.postMessage({ type: 'pickLive', file: s.file }))
      strip.append(chip)
    }
    return strip
  }

  function header(m, sessions, choice) {
    const frag = document.createDocumentFragment()
    const sel = el('select')
    sel.title = 'Which Claude Code session of this workspace to show'
    sel.append(new Option('Latest session (follows new ones)', 'latest'))
    if (choice === 'pinned') sel.append(new Option(`${m.title} (picked from Live now)`, 'pinned'))
    for (const s of sessions) sel.append(new Option(`${s.title} · ${ago(s.mtime)}`, s.id))
    sel.value = choice
    sel.addEventListener('change', () => vscode.postMessage({ type: 'pickSession', id: sel.value }))
    const exp = el('button', 'ghost-btn', '⤓ Export')
    exp.title = 'Save this session’s view as a markdown report'
    exp.addEventListener('click', () => vscode.postMessage({ type: 'export' }))
    frag.append(el('div', 'topbar', sel, exp))
    const live = liveStrip(lastLiveCurrent ?? null)
    if (live) frag.append(live)
    for (const w of m.warnings || []) {
      frag.append(el('div', 'callout bad', el('b', null, 'Transcript format: '), w, ` Claude Code${m.version ? ` ${m.version}` : ''} may have changed how it records sessions; figures that depend on it cannot be trusted until this extension is updated.`))
    }

    const pill = el('span', `pill ${m.state}`)
    pill.append(m.state === 'working' ? el('span', 'spinner') : el('span', 'pill-dot'))
    pill.append(m.state === 'working' ? 'Working' : m.state === 'idle' ? 'Waiting for you' : 'Stopped')
    const running = m.agents.filter(a => a.state === 'running').length + m.workflows.reduce((n, w) => n + w.phases.flatMap(p => p.agents).filter(a => a.state === 'running').length, 0)
    const facts = [
      m.model,
      running ? `${running} agent${running > 1 ? 's' : ''} running` : null,
      m.startedAt ? `ran ${dur(m.lastActivity - m.startedAt)}` : null,
      `active ${ago(m.lastActivity)}`,
    ].filter(Boolean)
    frag.append(el('div', 'hero', el('h1', null, m.title || m.sessionId), el('div', 'sub', pill, el('span', null, facts.join(' · ')))))
    return frag
  }

  // ---- plan limits ------------------------------------------------------

  const MIN = 60_000
  function until(resetsAt) {
    const ms = Date.parse(resetsAt || '') - Date.now()
    if (!(ms > 0)) return ''
    const mins = Math.ceil(ms / MIN)
    if (mins < 60) return `${mins}m`
    const h = Math.floor(mins / 60)
    return h < 24 ? `${h}h ${String(mins % 60).padStart(2, '0')}m` : `${Math.floor(h / 24)}d ${h % 24}h`
  }
  function resetAt(resetsAt) {
    const at = Date.parse(resetsAt || '')
    if (Number.isNaN(at)) return ''
    const d = new Date(at)
    const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    if (d.toDateString() === new Date().toDateString()) return time
    return `${d.toLocaleDateString([], at - Date.now() < 6 * 864e5 ? { weekday: 'short' } : { day: 'numeric', month: 'short' })} ${time}`
  }
  const level = p => (p >= 90 ? 'bad' : p >= 70 ? 'warn' : 'ok')

  // The windows you run out of, as gauges: the status bar's figures with room to read them.
  function limitsCard(L, m) {
    if (!L || !L.windows || !L.windows.length) return undefined
    const card = el('div', 'card limits')
    for (const w of L.windows) {
      const reset = w.resetsAt && Date.parse(w.resetsAt) <= Date.now()
      const p = reset ? 0 : w.percentUsed
      const fill = el('i', `fill ${level(p)}`)
      fill.style.width = `${Math.min(100, Math.max(p > 0 ? 1.5 : 0, p))}%`
      const left = until(w.resetsAt)
      const when = reset ? 'just reset' : resetAt(w.resetsAt)
      card.append(
        el(
          'div',
          'gauge',
          el('span', 'g-name', w.name || w.label),
          el('div', 'meter', fill),
          el('span', `g-pct ${level(p)}`, `${p}%`),
          el('span', 'g-reset', when ? `${when}${left ? ` · in ${left}` : ''}` : ''),
        ),
      )
    }
    const foot = []
    if (m && m.limits && m.limits.readings) {
      const s = el('span', null, 'This session ', el('b', null, `+${pct(m.limits.sessionInWindow)}%`), ' of the 5-hour window')
      s.title = `How much the 5-hour window rose at this session's own readings since it last reset (${m.limits.readings} readings, +${pct(m.limits.session)}% over the whole session). Another session running at the same time adds to the readings too.`
      foot.push(s)
    }
    // No context figure here: the mod's reading is the latest session's, which may not be the one shown.
    if (L.planAt) foot.push(el('span', 'muted', `limits updated ${ago(L.planAt)}`))
    if (L.error) foot.push(el('span', 'muted', L.error))
    if (foot.length) {
      const f = el('div', 'card-foot')
      foot.forEach((x, i) => (i ? f.append(el('span', 'sep', '·'), x) : f.append(x)))
      card.append(f)
    }
    return card
  }

  // ---- key figures ------------------------------------------------------

  function stats(m) {
    const t = m.totals
    const stat = (v, k, sub, title) => {
      const s = el('div', 'stat', el('div', 'v', v), el('div', 'k', k), sub ? el('div', 's', sub) : null)
      if (title) s.title = title
      return s
    }
    const byModel = m.byModel.length ? `\n\nBy model: ${m.byModel.map(b => `${b.model} ${fmt(b.fresh)} new / ${fmt(b.total)} all`).join(' · ')}\nMain thread ${fmt(m.mainTokens.fresh)} · sub-agents ${fmt(m.agentTokens.fresh)}` : ''
    return el(
      'div',
      'stats',
      stat(fmt(t.fresh), 'New tokens', `${fmt(t.cacheRead)} re-read from cache`, `input ${full(t.input)} + cache write ${full(t.cacheWrite)} + output ${full(t.output)}\nCached context re-read ${full(t.cacheRead)}: the conversation so far, read again on every request at a fraction of the price.${byModel}`),
      m.reported && m.reported.usd !== undefined
        ? stat(
            `$${m.reported.usd.toFixed(2)}`,
            'Cost',
            m.reported.stale ? 'at last exit, API prices' : 'API prices',
            m.reported.stale ? 'What Claude Code recorded when this session last exited, at API prices. It was resumed since, so the cost now is higher.' : 'From the cost-state record Claude Code wrote (API prices). On a subscription the plan limits above are what you spend.',
          )
        : null,
      m.contextNow ? stat(fmt(m.contextNow), 'Context now', 'last main request', 'Size of the last main-thread request') : null,
      stat(full(t.requests), 'Requests', `${fmt(t.output)} tokens written`, `main ${full(m.mainTokens.requests)} · sub-agents ${full(m.agentTokens.requests)}\nOutput ${full(t.output)} tokens, thinking included`),
    )
  }

  // ---- plan -------------------------------------------------------------

  function fileLink(p) {
    const link = el('span', 'link mono', p.split(/[\\/]/).pop())
    link.title = p
    link.addEventListener('click', () => vscode.postMessage({ type: 'openFile', path: p }))
    return link
  }

  function otherPlans(m) {
    if (!m.otherPlans.length) return undefined
    const sel = el('select')
    sel.append(new Option(`Other checklists (${m.otherPlans.length})`, ''))
    for (const o of m.otherPlans) sel.append(new Option(o, o))
    sel.addEventListener('change', () => sel.value && vscode.postMessage({ type: 'pickPlan', path: sel.value }))
    return el('div', 'more', sel)
  }

  function outlineBlock(o) {
    if (!o) return undefined
    const d = el('details', 'outline')
    d.open = opened.has('outline')
    d.addEventListener('toggle', () => {
      d.open ? opened.add('outline') : opened.delete('outline')
      persist()
    })
    d.append(el('summary', null, 'Plan-mode outline · ', fileLink(o.path)))
    for (const h of o.headings) d.append(el('div', `h${Math.min(h.level, 3)}`, h.text))
    return d
  }

  // Steps on show at once; the rest wait behind a "Show N …" line, closed every time the tab opens.
  const KEEP_STEPS = 5

  /**
   * Draws steps[from, to) in the open and folds the rest: the ones before into
   * "Show N earlier steps", the ones after into "Show N more steps". Each part
   * repeats its group heading, so a folded part never starts without one.
   */
  function foldedSteps(steps, from, to, make, key) {
    const rows = el('div', 'rows')
    const part = (box, list, offset) => {
      let group
      list.forEach((s, i) => {
        if (s.group && s.group !== group) {
          group = s.group
          box.append(el('div', 'group', group))
        }
        box.append(make(s, offset + i))
      })
    }
    const fold = (id, label, list, offset) => {
      if (!list.length) return
      const d = el('details', 'fold')
      d.open = opened.has(id)
      d.addEventListener('toggle', () => {
        d.open ? opened.add(id) : opened.delete(id)
        persist()
      })
      d.append(el('summary', 'link more', label))
      part(d, list, offset)
      rows.append(d)
    }
    fold(`${key}-earlier`, `Show ${from} earlier step${from > 1 ? 's' : ''}`, steps.slice(0, from), 0)
    part(rows, steps.slice(from, to), from)
    fold(`${key}-later`, `Show ${steps.length - to} more step${steps.length - to > 1 ? 's' : ''}`, steps.slice(to), to)
    return rows
  }

  // Steps from Claude's own progress notes, grouped by the prompt they answered: the newest five.
  function autoStepRows(steps) {
    const make = (s, i) =>
      row(s.state, `${i + 1}. ${s.text}`, meta(s.kind === 'activity' ? null : s.activity, who(s.agents, 3), s.to > s.from ? dur(s.to - s.from) : null), tokens(s.tokens), null, s.detail)
    return foldedSteps(steps, Math.max(0, steps.length - KEEP_STEPS), steps.length, make, 'auto')
  }

  // A checklist's five around where the work is: two done, the current step, two to come.
  function checklistWindow(steps) {
    const at = steps.findIndex(s => s.state === 'running' || s.state === 'next')
    const current = at < 0 ? steps.length : at
    const from = Math.max(0, Math.min(current - 2, steps.length - KEEP_STEPS))
    return [from, Math.min(steps.length, from + KEEP_STEPS)]
  }

  function planSection(m) {
    const p = m.plan
    if (!p) {
      const a = m.autoSteps
      const hint = el('div', 'hint', 'From Claude’s progress notes; hover a step for the whole note. Type ', el('code', null, '/track'), ' for a ticked checklist.')
      hint.title = 'No checklist in this session. /track (or asking for "a plan in PLAN.md with checkboxes; tick each step when done") gives the tab real steps to tick.'
      if (!a || !a.total) return section('plan', null, undefined, el('div', 'empty', 'No steps yet.'), hint, outlineBlock(m.outline), otherPlans(m))
      return section('plan', null, undefined, hint, outlineBlock(m.outline), autoStepRows(a.steps), otherPlans(m))
    }
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0
    const bar = el('div', 'bar', el('i'))
    bar.firstChild.style.width = `${pct}%`
    const top = el('div', 'progress', fileLink(p.path), bar, el('span', null, `${p.done}/${p.total} · ${pct}%`))
    const make = s => row(s.state, s.text, meta(who(s.agents)), s.tokens ? tokens(s.tokens) : el('span', 'muted', s.state === 'done' ? 'ticked before' : ''), null, s.detail)
    const [from, to] = checklistWindow(p.steps)
    const rows = foldedSteps(p.steps, from, to, make, 'plan')
    const body = [top]
    if (p.external) body.push(el('div', 'hint', 'Read from disk: only ticks made in this session have tick times, so earlier ticks show no tokens.'))
    body.push(rows, outlineBlock(m.outline), otherPlans(m))
    return section('plan', null, undefined, ...body)
  }

  // ---- workflows and agents --------------------------------------------

  // Prompt and report per agent id, fetched when a row is first opened; kept until the tab closes.
  const details = new Map()

  function detailBlock(a) {
    const d = details.get(a.id)
    const box = el('div', 'detail')
    if (!d) {
      box.append(el('div', 'muted', 'Reading the agent’s transcript…'))
      return box
    }
    if (d.error || d.missing) {
      box.append(el('div', 'muted', d.error ? `Could not read it: ${d.error}` : 'This agent has no transcript of its own.'))
      return box
    }
    const open = el('span', 'link', 'Open transcript')
    open.title = d.file
    open.addEventListener('click', e => {
      e.stopPropagation()
      vscode.postMessage({ type: 'openTranscript', id: a.id })
    })
    box.append(
      el('div', 'h', 'Prompt'),
      el('pre', null, d.prompt || '(empty)'),
      el('div', 'h', a.state === 'done' ? 'Final report' : 'Last message so far'),
      el('pre', null, d.report || '(nothing written yet)'),
      el('div', 'muted', open, ` · ${full(d.records)} records`),
    )
    return box
  }

  function agentRow(a, indent) {
    const key = `agent:${a.id}`
    const isOpen = a.id && opened.has(key)
    const r = row(
      a.state,
      `${a.id ? (isOpen ? '▾ ' : '▸ ') : ''}${a.label}`,
      meta(
        a.type && a.type !== a.label ? el('span', 'chip ghost', a.type) : null,
        a.model,
        a.toolCalls !== undefined ? `${a.toolCalls} tool calls` : null,
        a.lastTool ? el('span', 'mono', a.lastTool) : null,
        a.startedAt ? (a.endedAt ? `took ${dur(a.endedAt - a.startedAt)}` : `running ${dur(Date.now() - a.startedAt)}`) : null,
      ),
      tokens(a.tokens, true),
      [indent ? `indent${indent > 1 ? ` indent${Math.min(indent, 3)}` : ''}` : '', a.id ? 'clickable' : ''].filter(Boolean).join(' '),
    )
    if (!a.id) return r
    r.addEventListener('click', () => {
      isOpen ? opened.delete(key) : opened.add(key)
      if (!isOpen && !details.has(a.id)) vscode.postMessage({ type: 'agentDetail', id: a.id })
      persist()
      render(last)
    })
    if (!isOpen) return r
    if (!details.has(a.id)) vscode.postMessage({ type: 'agentDetail', id: a.id })
    const frag = document.createDocumentFragment()
    const d = detailBlock(a)
    if (indent) d.classList.add(`indent${Math.min(indent, 3)}`)
    frag.append(r, d)
    return frag
  }

  function workflowSection(m) {
    if (!m.workflows.length) return undefined
    const body = m.workflows.map(w => {
      const box = el('div', 'rows')
      const state = w.status === 'completed' ? 'done' : w.status === 'failed' ? 'failed' : 'running'
      box.append(row(state, w.name, meta(`${w.done}/${w.total} agents`, w.reportedTokens ? `Claude Code reports ${fmt(w.reportedTokens)}` : null), tokens(w.tokens, true)))
      for (const p of w.phases) {
        box.append(el('div', 'group', p.title))
        for (const a of p.agents) box.append(agentRow(a, 1))
      }
      return box
    })
    return section('workflows', 'Workflows', `${m.workflows.length}`, ...body)
  }

  // Agents an agent started sit under it.
  function agentSection(m) {
    if (!m.agents.length) return undefined
    const running = m.agents.filter(a => a.state === 'running').length
    const ids = new Set(m.agents.map(a => a.id))
    const children = new Map()
    for (const a of m.agents) if (a.parent && ids.has(a.parent)) children.set(a.parent, [...(children.get(a.parent) ?? []), a])
    const rows = el('div', 'rows')
    const add = (a, depth) => {
      rows.append(agentRow(a, depth))
      for (const c of (children.get(a.id) ?? []).sort((x, y) => (x.startedAt ?? 0) - (y.startedAt ?? 0))) add(c, depth + 1)
    }
    for (const a of m.agents) if (!(a.parent && ids.has(a.parent))) add(a, 0)
    const nested = m.agents.length - [...m.agents].filter(a => !(a.parent && ids.has(a.parent))).length
    return section('agents', 'Sub-agents', `${running ? `${running} running · ` : ''}${m.agents.length} total${nested ? ` · ${nested} nested` : ''}`, rows)
  }

  const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

  // Every agent's run on one time axis; more than the in-flight limit at once is flagged.
  function timelineSection(m) {
    const t = m.timeline
    if (!t || t.bars.length < 2) return undefined
    const span = Math.max(1, t.end - t.start)
    const body = []
    if (t.over.length) {
      const worst = t.over.reduce((a, b) => (b.count > a.count ? b : a))
      body.push(
        el(
          'div',
          'callout',
          el('b', null, `${t.peak} agents ran at once`),
          ` (${clock(worst.from)}–${clock(worst.to)}${t.over.length > 1 ? `, and ${t.over.length - 1} more stretch${t.over.length > 2 ? 'es' : ''} over the limit` : ''}). The rule is at most ${t.limit} in flight; the rest should wait their turn.`,
        ),
      )
    }
    const strip = el('div', 'timeline')
    for (const b of t.bars) {
      const track = el('div', 'track')
      const bar = el('i', `bar ${b.state}`)
      bar.style.left = `${((b.from - t.start) / span) * 100}%`
      bar.style.width = `${Math.max(0.6, ((b.to - b.from) / span) * 100)}%`
      track.append(bar)
      const line = el('div', 'tl', el('span', 'tl-name', b.parent ? `↳ ${b.label}` : b.label), track)
      line.title = `${b.label}${b.type && b.type !== b.label ? ` (${b.type})` : ''}: ${clock(b.from)}–${clock(b.to)}, ${dur(b.to - b.from)}, ${b.state}`
      strip.append(line)
    }
    strip.append(el('div', 'tl axis', el('span', 'tl-name', ''), el('div', 'axis-labels', el('span', null, clock(t.start)), el('span', null, clock(t.end)))))
    body.push(strip)
    if (t.more) body.push(el('div', 'muted more', `+${t.more} more agents not drawn`))
    return section('timeline', 'Agent timeline', `peak ${t.peak} at once${t.over.length ? ' · over the limit' : ''}`, ...body)
  }

  // ---- turns ------------------------------------------------------------

  function turnSection(m) {
    const t = m.turns
    if (!t.length) return section('turns', null, undefined, el('div', 'empty', 'No prompts yet.'))
    const make = (x, i) =>
      row(
        x.state,
        `${i + 1}. ${x.text}`,
        meta(
          who(x.agents),
          x.skills.length ? el('span', null, `skills: ${x.skills.join(', ')}`) : null,
          x.spawned.length ? el('span', null, `spawned: ${x.spawned.map(s => s.type).join(', ')}`) : null,
          ago(x.at),
        ),
        tokens(x.tokens, true),
      )
    const rows = el('div', 'rows')
    const KEEP = 12
    if (t.length > KEEP) {
      const earlier = el('details', null)
      earlier.open = !closed.has('turns-earlier')
      earlier.addEventListener('toggle', () => {
        earlier.open ? closed.delete('turns-earlier') : closed.add('turns-earlier')
        persist()
      })
      earlier.append(el('summary', 'link more', `${t.length - KEEP} earlier prompts`), ...t.slice(0, t.length - KEEP).map(make))
      rows.append(earlier)
    }
    t.slice(-KEEP).forEach((x, i) => rows.append(make(x, Math.max(0, t.length - KEEP) + i)))
    return section('turns', null, undefined, rows)
  }

  // ---- plugins and skills ----------------------------------------------

  // Green while the source is doing work right now; an empty slot otherwise keeps the labels aligned.
  function dot(reasons) {
    const on = Array.isArray(reasons) ? reasons.length > 0 : reasons === true
    const d = el('span', `dot${on ? ' on' : ''}`)
    if (on) d.title = Array.isArray(reasons) ? `Active now: ${reasons.join('; ')}` : 'Active now'
    return d
  }

  function sourceSection(m) {
    const s = m.sources
    const body = []
    const reqs = m.mainTokens.requests
    const active = s.rows.filter(r => r.active.length)
    if (s.unusedNames.length) {
      const names = el('div', 'chips')
      for (const n of s.unusedNames) names.append(el('span', 'chip ghost', n))
      const head = el('div', 'callout-head', el('b', null, `${s.unusedNames.length} loaded, never used`), el('span', 'muted', ` · ≈${fmt(s.unusedPerRequest)} tokens in every request · ≈${fmt(s.unusedResent)} re-sent this session`))
      head.title = `Re-sent in ${full(reqs)} main-thread requests${s.subRequests ? ` and, through the sub-agents’ own listings, in ${full(s.subRequests)} sub-agent requests` : ''}.`
      body.push(el('div', 'callout', head, names, el('div', 'muted small', 'Switch off what this kind of task never needs: “Copy /route” on a row copies the router command that drops it.')))
    } else body.push(el('div', 'callout ok', 'Every switchable plugin and MCP server loaded in this session was used.'))
    if (active.length) {
      const line = el('div', 'activenow', dot(true), el('b', null, 'Active now: '))
      active.forEach((r, i) => {
        if (i) line.append(' · ')
        line.append(el('span', null, r.label), el('span', 'muted', ` (${r.active.join('; ')})`))
      })
      body.push(line)
    }

    const across = s.across
    const showAcross = across && across.sessions > 1
    const tally = a => (a.unused ? `unused in ${a.unused} of ${across.sessions}` : a.used ? `used in ${a.used} of ${across.sessions}` : `loaded in ${a.loaded} of ${across.sessions}`)
    const maxResent = Math.max(1, ...s.rows.map(r => r.resent || 0))
    const heads = [['Source', ''], ['Status', ''], ['Re-sent ≈', 'n'], ['Per request ≈', 'n'], ['Uses', 'n']]
    const table = el('table', 'sources')
    const head = el('tr')
    for (const [h, c] of heads) head.append(el('th', c || null, h))
    table.append(el('thead', null, head))
    const tbody = el('tbody')
    for (const r of s.rows) {
      const isOpen = opened.has(r.key)
      const tr = el('tr', `src${isOpen ? ' open' : ''}`)
      tr.title = r.drop || ''
      const status = { unused: 'unused', hooks: 'hooks only', used: 'used', idle: 'idle' }[r.verdict]
      const name = el('td', 'name', el('span', 'caret', isOpen ? '▾' : '▸'), dot(r.active), el('span', null, r.label))
      if (r.route) {
        const copy = el('button', 'copy', `Copy ${r.route.command}`)
        copy.title = `Copies "${r.route.command}" for you to paste into Claude Code, then /reload-plugins. Profile ${r.route.profile} leaves ${r.label} out${r.route.loses.length ? `, but also ${r.route.loses.join(', ')}, which this session used` : ' and keeps everything this session used'}. Nothing is switched from here.`
        copy.addEventListener('click', e => {
          e.stopPropagation()
          vscode.postMessage({ type: 'copyRoute', command: r.route.command })
        })
        name.append(copy)
      }
      const verdict = el('span', `verdict ${r.verdict}`, status)
      const statusCell = el('td', null, verdict)
      if (showAcross && r.across && r.across.loaded) statusCell.append(el('div', 'muted small', tally(r.across)))
      const share = el('i')
      share.style.width = `${Math.max(r.resent ? 2 : 0, ((r.resent || 0) / maxResent) * 100)}%`
      const resent = el('td', 'n', el('span', null, fmt(r.resent)), el('span', `minibar ${r.verdict}`, share))
      if (r.subResent) resent.title = `main thread ${full(r.resent - r.subResent)} + sub-agents’ own listings ${full(r.subResent)} (${r.subAgents} sub-agents)`
      tr.append(name, statusCell, resent, el('td', 'n', fmt(r.perRequest)), el('td', 'n', r.uses ? full(r.uses) : '—'))
      tr.addEventListener('click', () => {
        opened.has(r.key) ? opened.delete(r.key) : opened.add(r.key)
        persist()
        render(last)
      })
      tbody.append(tr)
      if (isOpen) {
        const kv = el('div', 'kv')
        const fact = (k, v, title) => {
          if (!v) return
          const x = el('div', null, el('span', 'muted', k), el('b', null, v))
          if (title) x.title = title
          kv.append(x)
        }
        fact('Hook runs', r.hookRuns ? full(r.hookRuns) : '')
        fact('Injected by hooks ≈', r.hookInjected ? fmt(r.hookInjected) : '')
        fact('Loaded on use ≈', r.invoked ? fmt(r.invoked) : '', r.onDemand ? `includes ≈${full(r.onDemand)} of tool schemas ToolSearch loaded` : '')
        fact('Sub-agent tokens', r.agentTokens ? fmt(r.agentTokens) : '')
        if (showAcross && r.across && r.across.loaded) fact(`Last ${across.sessions} sessions`, `${tally(r.across)} · ≈${fmt(r.across.resent)} re-sent`)
        const list = el('div', 'itemlist', el('span', 'h', 'Item'), el('span', 'h n', 'Listed ≈'), el('span', 'h n', 'In sub-agents ≈'), el('span', 'h n', 'Uses'), el('span', 'h n', 'Tokens on use'))
        const all = opened.has(`${r.key}:all`)
        const shown = all ? r.items : r.items.slice(0, 15)
        for (const it of shown) {
          list.append(
            el('span', 'mono', dot(it.active), `${it.name}${it.kind ? ` (${it.kind})` : ''}`),
            el('span', 'n', it.listing ? fmt(it.listing) : ''),
            el('span', 'n', it.subResent ? fmt(it.subResent) : ''),
            el('span', 'n', it.uses ? full(it.uses) : ''),
            el('span', 'n', it.tokens ? fmt(it.tokens) : ''),
          )
        }
        if (r.items.length > shown.length) {
          const more = el('span', 'link small', `Show all ${r.items.length}`)
          more.addEventListener('click', e => {
            e.stopPropagation()
            opened.add(`${r.key}:all`)
            persist()
            render(last)
          })
          list.append(more)
        }
        const td = el('td', null, r.drop ? el('div', 'muted small', r.drop) : null, kv.childNodes.length ? kv : null, r.items.length ? list : null)
        td.colSpan = heads.length
        tbody.append(el('tr', 'items', td))
      }
    }
    table.append(tbody)
    body.push(el('div', 'tablewrap', table))
    return section('sources', null, undefined, ...body)
  }

  // How the figures are made: folded away, one click from any tab.
  function legend(m) {
    const c = m.calibration
    const d = el('details', 'legend')
    d.open = opened.has('legend')
    d.addEventListener('toggle', () => {
      d.open ? opened.add('legend') : opened.delete('legend')
      persist()
    })
    const across = m.sources && m.sources.across
    d.append(
      el('summary', null, 'How these numbers are counted'),
      el('p', null, el('b', null, 'New tokens'), ' = input + cache writes + output: the work each step added. ', el('b', null, 'Re-read'), ' = the cached conversation read again on every request: cheaper per token, but it grows with every plugin listing in context.'),
      el(
        'p',
        null,
        c && c.measured
          ? `≈ figures estimate what listings, skill bodies, hook injections and MCP results put into the context, at this session’s ${c.charsPerToken} characters per token (its first request: ${full(c.chars)} characters, ${full(c.tokens)} tokens). Request totals are exact, from the transcript.`
          : '≈ figures estimate (characters ÷ 4) what listings, skill bodies, hook injections and MCP results put into the context. Request totals are exact, from the transcript.',
      ),
      el('p', null, '“+x% 5h” is the share of the 5-hour plan window. Claude Code reads it once per turn, so each rise is spread over that turn’s requests by tokens, and short steps carry an approximate share. A step runs from one tick of the plan to the next, so it counts every agent that worked in that time.'),
      el('p', null, `A green dot marks a source doing work right now: one of its agents running, its skill or MCP tool used in the current prompt, or one of its hooks run in the last 90 seconds.${across && across.sessions > 1 ? ` “Last ${across.sessions} sessions” counts this project’s most recent sessions, this one included${across.pending ? ` (${across.pending} still being read)` : ''}.` : ''}`),
    )
    return d
  }

  // ---- tabs -------------------------------------------------------------

  function tabs(m) {
    const a = m.autoSteps
    const p = m.plan
    const agentCount = m.agents.length + m.workflows.reduce((n, w) => n + w.phases.reduce((k, ph) => k + ph.agents.length, 0), 0)
    const runningAgents = m.agents.filter(x => x.state === 'running').length
    // The switchable ones the callout names: the count you can act on.
    const unused = m.sources.unusedNames.length
    const list = [
      { id: 'turns', label: 'Prompts', count: String(m.turns.length), draw: () => turnSection(m) },
      { id: 'plan', label: p ? 'Plan' : 'Steps', count: p ? `${p.done}/${p.total}` : a && a.total ? String(a.total) : '0', draw: () => planSection(m) },
      { id: 'sources', label: 'Plugins', count: unused ? `${unused} unused` : String(m.sources.rows.length), warn: unused > 0, draw: () => sourceSection(m) },
      agentCount ? { id: 'agents', label: 'Agents', count: runningAgents ? `${runningAgents} running` : String(agentCount), live: runningAgents > 0, draw: () => [timelineSection(m), workflowSection(m), agentSection(m)] } : null,
    ].filter(Boolean)
    if (!list.some(t => t.id === tab)) tab = list[0].id
    const bar = el('div', 'tabs')
    bar.setAttribute('role', 'tablist')
    for (const t of list) {
      const b = el('button', `tab${t.id === tab ? ' on' : ''}`, t.label, el('span', `badge${t.warn ? ' warn' : ''}${t.live ? ' live' : ''}`, t.count))
      b.setAttribute('role', 'tab')
      b.setAttribute('aria-selected', String(t.id === tab))
      b.addEventListener('click', () => {
        if (tab === t.id) return
        tab = t.id
        persist()
        render(last)
      })
      bar.append(b)
    }
    const active = list.find(t => t.id === tab)
    const drawn = [].concat(active.draw()).filter(Boolean)
    const panel = el('div', 'tabpanel', ...drawn)
    panel.setAttribute('role', 'tabpanel')
    return [bar, panel]
  }

  function render(msg) {
    if (!msg) return
    const m = msg.model
    root.replaceChildren(header(m, msg.sessions, msg.choice), limitsCard(lastLimits, m) || '', stats(m), ...tabs(m), legend(m))
  }

  window.addEventListener('message', e => {
    const msg = e.data
    if (msg.type === 'model') {
      // Another session's agents share no ids with this one's: their details go.
      if (last && last.model.sessionId !== msg.model.sessionId) details.clear()
      last = msg
      persist()
      render(msg)
    } else if (msg.type === 'limits') {
      lastLimits = msg.limits
      render(last)
    } else if (msg.type === 'live' && Array.isArray(msg.live)) {
      lastLive = msg.live
      lastLiveCurrent = msg.current
      render(last)
    } else if (msg.type === 'agentDetail' && typeof msg.id === 'string') {
      details.set(msg.id, msg.detail || { missing: true })
      render(last)
    } else if (msg.type === 'empty') root.replaceChildren(el('p', 'muted', msg.reason))
    else if (msg.type === 'error') root.replaceChildren(el('p', 'error', `Could not read the session: ${msg.message}`))
  })
  vscode.postMessage({ type: 'ready' })
})()
