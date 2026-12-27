// What the status bar item and its hover show, as pure functions: no vscode
// import, so `node --test` runs them (format.test.js).
//
// Three levels, each saying more than the one above it:
//   status bar  the 5h and 7d percentages; a reset countdown only once a window
//               is close to its limit; a model week (Fable) only once it matters
//   hover       every window as a coloured bar with its reset, then context and cost
//   Plan tab    everything else (plan/, media/)
const LABELS = { five_hour: '5h', seven_day: '7d', spend_limit: 'spend', session: '5h', weekly_all: '7d' }
const NAMES = { five_hour: '5-hour', seven_day: 'Weekly', spend_limit: 'Spend', session: '5-hour', weekly_all: 'Weekly' }
// The plan endpoint's kinds for the two windows the mod also reads from response headers.
const SAME_WINDOW = { session: 'five_hour', weekly_all: 'seven_day' }
const CORE = new Set(['five_hour', 'seven_day', 'session', 'weekly_all'])
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
// From NEAR a window shows its reset countdown in the status bar; bars turn amber at WARN, red at BAD.
const NEAR = 80
const WARN = 70
const BAD = 90
// A model-scoped week (Fable) joins the status bar from here, or when it is the highest window.
const SCOPED_FROM = 50

const label = kind => LABELS[kind] ?? kind
const nameOf = w => w.name ?? NAMES[w.kind] ?? w.label

// "2h05m" style countdown to a reset; '' when unknown or past.
function until(resetsAt, now) {
  if (resetsAt === undefined) return ''
  const ms = Date.parse(resetsAt) - now
  if (!(ms > 0)) return ''
  const mins = Math.ceil(ms / MINUTE)
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h${String(mins % 60).padStart(2, '0')}m`
  return `${Math.floor(hours / 24)}d${hours % 24}h`
}

// The wall-clock time a window resets: "1:00 PM" today, "Sat 7:30 PM" within
// the week, "21 Oct 7:30 PM" beyond. `opts` pins locale and zone for tests.
function resetClock(resetsAt, now, opts = {}) {
  const at = Date.parse(resetsAt ?? '')
  if (Number.isNaN(at)) return ''
  const { locale, timeZone } = opts
  const fmt = (t, o) => new Intl.DateTimeFormat(locale, { timeZone, ...o }).format(t)
  const day = t => new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(t)
  const time = fmt(at, { hour: 'numeric', minute: '2-digit' })
  if (day(at) === day(now)) return time
  if (at - now < 6 * DAY) return `${fmt(at, { weekday: 'short' })} ${time}`
  return `${fmt(at, { day: 'numeric', month: 'short' })} ${time}`
}

const isReset = (w, now) => w.resetsAt !== undefined && Date.parse(w.resetsAt) <= now

// Windows from GET /api/oauth/usage, the reply /usage draws: `limits` names
// each one, the model-scoped weeks (Fable) included; a reply without it still
// carries the five_hour / seven_day objects.
function planWindows(body) {
  if (Array.isArray(body?.limits) && body.limits.length > 0) {
    return body.limits
      .filter(l => typeof l?.percent === 'number')
      .map(l => {
        const scoped = l.scope?.model?.display_name ?? l.scope?.surface?.display_name
        return {
          kind: l.kind,
          label: scoped ?? label(l.kind),
          name: scoped ? `${scoped} week` : NAMES[l.kind] ?? l.kind,
          percentUsed: l.percent,
          resetsAt: l.resets_at ?? undefined,
        }
      })
  }
  return ['five_hour', 'seven_day']
    .filter(k => typeof body?.[k]?.utilization === 'number')
    .map(k => ({ kind: k, label: label(k), name: NAMES[k], percentUsed: Math.round(body[k].utilization), resetsAt: body[k].resets_at ?? undefined }))
}

// Windows from the mod's latest.json (response headers: 5h and 7d only).
const fileWindows = file =>
  (file?.rateLimits ?? []).map(l => ({ kind: l.kind, label: label(l.kind), name: NAMES[l.kind] ?? l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt }))

// The plan reading when it is as fresh as the mod's last turn; otherwise the
// mod's 5h / 7d with the plan's other windows (Fable) kept beside them.
function pickWindows(file, plan) {
  if (plan === undefined) return fileWindows(file)
  if (file === undefined || plan.at >= file.at - 2 * MINUTE) return plan.windows
  const own = fileWindows(file)
  const kept = plan.windows.filter(w => !own.some(o => o.kind === (SAME_WINDOW[w.kind] ?? w.kind)))
  return [...own, ...kept]
}

/**
 * What the Office tab's wall board shows of a reading: the 5-hour and the weekly limit and when they were read. A model's own
 * week (Fable) is not on it. Nothing when neither of the two was read.
 */
function wallBoard(reading) {
  const pick = kinds => {
    const w = reading?.windows.find(x => kinds.includes(x.kind))
    return w && { percent: w.percentUsed, resetsAt: w.resetsAt }
  }
  const [five, week] = [pick(['five_hour', 'session']), pick(['seven_day', 'weekly_all'])]
  if (!five && !week) return undefined
  return { five, week, at: Math.max(reading.planAt ?? 0, reading.fileAt ?? 0) || undefined }
}

const worstPercent = (windows, now) => Math.max(0, ...windows.filter(w => !isReset(w, now)).map(w => w.percentUsed))

/** 'ok' | 'warn' | 'bad', for colour. */
const level = p => (p >= BAD ? 'bad' : p >= WARN ? 'warn' : 'ok')

// 5h and 7d always; a model week only once it is worth a glance.
function glanceWindows(windows, now) {
  const worst = worstPercent(windows, now)
  return windows.filter(
    w => CORE.has(w.kind) || (!isReset(w, now) && (w.percentUsed >= SCOPED_FROM || (w.percentUsed > 0 && w.percentUsed === worst))),
  )
}

/** The status bar text: "5h 12% · 7d 36%", or "5h 84% ↻1h20m · 7d 40%" near a limit. */
function statusText(windows, file, now) {
  const parts = glanceWindows(windows, now).map(w => {
    if (isReset(w, now)) return `${w.label} 0%`
    const left = w.percentUsed >= NEAR ? until(w.resetsAt, now) : ''
    return `${w.label} ${w.percentUsed}%${left ? ` ↻${left}` : ''}`
  })
  if (parts.length === 0 && file?.context?.percent !== undefined) return `ctx ${file.context.percent}%`
  return parts.length > 0 ? parts.join(' · ') : 'Claude usage'
}

// A ten-cell bar in theme colours. VS Code's hover sanitizer keeps a <span>'s
// style only when it is exactly `color:<#hex | var(--vscode-…)>;`, so nothing else goes in.
const CELLS = 10
const COLOR = { ok: 'var(--vscode-charts-blue)', warn: 'var(--vscode-charts-yellow)', bad: 'var(--vscode-charts-red)' }
function bar(p) {
  const n = Math.max(0, Math.min(CELLS, Math.round(p / (100 / CELLS))))
  const on = p > 0 ? Math.max(1, n) : 0
  const filled = on ? `<span style="color:${COLOR[level(p)]};">${'▰'.repeat(on)}</span>` : ''
  const empty = on < CELLS ? `<span style="color:var(--vscode-disabledForeground);">${'▱'.repeat(CELLS - on)}</span>` : ''
  return filled + empty
}

const compact = n => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n))

function ago(at, now) {
  const m = Math.round((now - at) / MINUTE)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
}

/** The hover, as markdown lines: a table of windows, then context and cost, then freshness. */
function tooltipLines(windows, file, plan, now, opts) {
  const lines = ['**Claude plan usage**', '']
  if (windows.length === 0) lines.push('No plan reading yet. One arrives with the first reply on a subscription.')
  else {
    lines.push('| Limit | | Used | Resets |', '|:--|:--|--:|:--|')
    for (const w of windows) {
      if (isReset(w, now)) {
        lines.push(`| ${nameOf(w)} | ${bar(0)} | 0% | just reset |`)
        continue
      }
      const at = resetClock(w.resetsAt, now, opts)
      const left = until(w.resetsAt, now)
      const pct = w.percentUsed >= WARN ? `**${w.percentUsed}%**` : `${w.percentUsed}%`
      lines.push(`| ${nameOf(w)} | ${bar(w.percentUsed)} | ${pct} | ${at ? `${at}${left ? ` · in ${left}` : ''}` : '—'} |`)
    }
  }
  const { tokens, window, percent } = file?.context ?? {}
  const facts = []
  if (tokens !== undefined) facts.push(`$(symbol-namespace) Context **${percent}%** of ${compact(window)}`)
  if (file?.cost?.usd > 0) facts.push(`$(credit-card) **$${file.cost.usd.toFixed(2)}** session, API-priced`)
  if (facts.length) lines.push('', facts.join(' &nbsp;·&nbsp; '))
  const ages = []
  if (plan !== undefined) ages.push(`limits ${ago(plan.at, now)}`)
  if (file !== undefined) ages.push(`context ${ago(file.at, now)}, latest session`)
  lines.push('', `_${ages.length ? `Updated ${ages.join(' · ')}. ` : ''}Click for steps, agents and tokens._`)
  return lines
}

module.exports = { until, resetClock, planWindows, fileWindows, pickWindows, glanceWindows, statusText, tooltipLines, wallBoard, worstPercent, level, bar, MINUTE, NEAR, WARN, BAD }
