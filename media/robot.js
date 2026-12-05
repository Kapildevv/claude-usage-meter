// Draws the Robot model the extension posts. Every string goes in as a text
// node or a title attribute, never as HTML. The page sends one message, "ready".
;(function () {
  const vscode = acquireVsCodeApi()
  const root = document.getElementById('root')
  let last
  let foot

  function el(tag, cls, ...kids) {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    for (const k of kids) if (k !== undefined && k !== null && k !== false) e.append(k instanceof Node ? k : String(k))
    return e
  }

  const kTokens = n => `${Math.round(n / 1000)}k`
  const count = n => (n || 0).toLocaleString()
  const plural = (n, one, many) => `${count(n)} ${n === 1 ? one : many || `${one}s`}`

  function ago(t) {
    if (!t) return ''
    const s = Math.max(0, Math.round((Date.now() - t) / 1000))
    if (s < 60) return `${s}s ago`
    if (s < 3600) return `${Math.round(s / 60)}m ago`
    if (s < 86400) return `${Math.round(s / 3600)}h ago`
    return `${Math.round(s / 86400)}d ago`
  }

  function block(title, badge, ...body) {
    return el('section', 'block', el('h3', null, title, badge !== undefined && el('span', 'badge', badge)), ...body)
  }

  // The same gauge the Plan tab draws for the plan limits: name, bar, figure, a line of detail.
  function gauge(name, share, level, figure, detail, hover) {
    const fill = el('i', `fill ${level}`)
    fill.style.width = `${Math.min(100, Math.max(share > 0 ? 1.5 : 0, share * 100))}%`
    const g = el('div', 'gauge', name, el('div', 'meter', fill), el('span', `g-pct ${level}`, figure), el('span', 'g-reset', detail))
    if (hover) g.title = hover
    return g
  }

  function needs(m) {
    if (!m.needsTotal) return block('Needs you', undefined, el('div', 'clear', '✓ All clear'))
    const list = el('div', 'needs')
    for (const n of m.needs) {
      const row = el('div', `need ${n.level}`, el('span', 'mark', n.level === 'act' ? '●' : '▲'), el('span', null, n.text))
      row.title = `${n.level === 'act' ? 'Act now' : 'Worth a look'}. ${n.hint || ''}`
      list.append(row)
    }
    if (m.needsTotal > m.needs.length) list.append(el('div', 'need more', el('span', 'mark', ''), el('span', 'muted', `+ ${m.needsTotal - m.needs.length} more`)))
    return block('Needs you', m.needsTotal, list)
  }

  function stat(value, level, key, sub, hover) {
    const s = el('div', 'stat', el('div', `v ${level || ''}`, value), el('div', 'k', key), el('div', 's', sub || ' '))
    if (hover) s.title = hover
    return s
  }

  function numbers(m) {
    const n = m.numbers
    return el(
      'div',
      'stats',
      stat(`${n.working}/${n.open}`, '', 'tabs working', n.open ? `${plural(n.open, 'tab')} open` : 'no tab open', 'Claude Code sessions that are mid-turn, of all that are open on this computer.'),
      stat(String(n.waiting), n.waiting ? 'warn' : '', 'waiting', n.waiting ? 'marked waiting by Claude Code' : 'none', 'Tabs Claude Code marks as waiting. That usually means a permission prompt or a question is open in them.'),
      stat(n.fullest ? kTokens(n.fullest.ctx) : '–', n.fullest && n.fullest.level !== 'ok' ? n.fullest.level : '', 'fullest tab', n.fullest ? n.fullest.title : 'no reading yet', `Context of the fullest tab. Amber from ${kTokens(m.marks.warn)}, red from ${kTokens(m.marks.high)}: hand over to a new tab.`),
      stat(count(n.files), '', 'uncommitted files', n.dirtyRepos ? `${count(n.staged)} staged · ${plural(n.dirtyRepos, 'repo')}` : 'every repo is clean', 'Changed, staged and new files across the repositories with an open tab.'),
    )
  }

  const STATE = { busy: ['●', 'working'], waiting: ['◆', 'waiting'], idle: ['○', 'idle'] }

  function tabs(m) {
    if (!m.tabs.length) return block('Tabs', 0, el('p', 'muted', 'No Claude Code tab is open.'))
    const card = el('div', 'card limits')
    for (const t of m.tabs) {
      const [mark, word] = STATE[t.status] || STATE.idle
      const st = el('span', `st ${t.status}`, mark)
      const name = el('span', 'g-name', st, t.title)
      const state = word === 'idle' ? (t.last ? `idle ${ago(t.last).replace(' ago', '')}` : 'idle') : t.status === 'waiting' && t.why ? `waiting: ${t.why}` : word
      const where = [t.repo && (t.branch ? `${t.repo} · ${t.branch}` : t.repo), t.model, state].filter(Boolean).join(' · ')
      const figure = t.ctx === null ? '–' : kTokens(t.ctx)
      const hover = `${t.title}\n${t.ctx === null ? 'Context not read yet' : `${count(t.ctx)} tokens of context; hand over at ${kTokens(m.marks.high)}`}\n${where}`
      card.append(gauge(name, t.fill, t.level === 'none' ? 'ok' : t.level, figure, where, hover))
    }
    const legend = el('p', 'r-legend', `● working · ◆ waiting · ○ idle · bar = context used, full at ${kTokens(m.marks.high)} (hand over) · amber from ${kTokens(m.marks.warn)}`)
    return block('Tabs', m.tabs.length, card, legend)
  }

  function repos(m) {
    const dirty = m.repos.filter(r => r.total > 0 || r.error)
    const clean = m.repos.filter(r => !r.total && !r.error)
    if (!m.repos.length) return block('Uncommitted files', undefined, el('p', 'muted', 'No open tab works in a git repository.'))
    const body = []
    if (dirty.length) {
      const card = el('div', 'card limits')
      for (const r of dirty) {
        const name = el('span', 'g-name', r.label)
        if (r.error) {
          card.append(gauge(name, 0, 'bad', '!', `git failed: ${r.error}`, r.error))
          continue
        }
        const detail = [r.branch, `${count(r.staged)} staged`, r.changed && `${count(r.changed)} changed`, r.fresh && `${count(r.fresh)} new`, r.ahead && `${count(r.ahead)} not pushed`].filter(Boolean).join(' · ')
        card.append(gauge(name, r.share, 'ok', count(r.total), detail, `${r.label}: ${count(r.staged)} of ${plural(r.total, 'file')} staged`))
      }
      body.push(card, el('p', 'r-legend', 'bar = share of the changed files already staged · this tab only reads; stage and commit in the editor'))
    }
    if (clean.length) body.push(el('p', 'r-legend', `Clean: ${clean.map(r => r.label).join(', ')}`))
    return block('Uncommitted files', dirty.length || undefined, ...body)
  }

  function stamp() {
    if (foot && last) foot.textContent = `Read-only · every open Claude Code tab on this computer · updated ${ago(last.at)}`
  }

  function render() {
    foot = el('p', 'r-foot')
    root.replaceChildren(needs(last), numbers(last), tabs(last), repos(last), foot)
    stamp()
  }

  window.addEventListener('message', e => {
    const msg = e.data
    if (!msg) return
    if (msg.type === 'robot' && msg.model) {
      last = msg.model
      render()
    } else if (msg.type === 'fresh' && last) {
      last.at = msg.at
      stamp()
    } else if (msg.type === 'error') {
      root.replaceChildren(el('p', 'muted', `Could not read the tabs: ${msg.message}`))
    }
  })
  setInterval(stamp, 5000)
  vscode.postMessage({ type: 'ready' })
})()
