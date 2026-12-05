// Pure logic for the Plan Progress tab: Claude Code transcript records in, the
// steps, agents, tokens and plugin footprint the webview draws out. No fs and no
// vscode here, so `node --test` covers all of it; sources.js does the disk reads.
'use strict'

const BUILTIN_AGENTS = new Set(['claude', 'claude-code-guide', 'Explore', 'general-purpose', 'Plan', 'statusline-setup'])
// A sub-agent with no hand-back still counts as running while its file moved this recently.
const AGENT_STALE = 5 * 60_000
// A main thread that has not finished its turn but wrote nothing for this long was interrupted or closed.
const SESSION_STALE = 30 * 60_000
const PLAN_TOOLS = new Set(['Write', 'Edit', 'MultiEdit'])
const CHECKBOX = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/
const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/
const FENCE = /^\s{0,3}(?:```|~~~)/
const PLAN_NAME = /plan|task|todo|progress|checklist/i
// A superpowers plan someone else wrote counts for this session when it moved this close to it.
const EXTERNAL_PLAN_WINDOW = 12 * 60 * 60_000
// Progress notes shorter than this ("Done.", "Now the tests:") join the step before them.
const NOTE_MIN = 20
// What the model kept of each assistant text block: enough for a step title and its hover.
const NOTE_HEAD = 300
// A plugin whose hook ran this recently counts as active right now.
const HOOK_ACTIVE = 90_000

// Characters / 4: the usual English estimate. Listings and skill bodies are not
// counted by the API separately, so these figures are approximate and labelled so.
const approxTokens = s => Math.ceil(String(s ?? '').length / 4)

function time(r) {
  const t = Date.parse(r?.timestamp)
  return Number.isFinite(t) ? t : undefined
}

function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map(b => (b?.type === 'text' ? b.text : b?.type === 'tool_result' ? textOf(b.content) : ''))
    .join('\n')
}

function short(s, n) {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

// The lines of a markdown text outside fenced code: a "# comment" in a bash
// block is not a heading, and a "- [ ]" in an example is not a step.
function proseLines(s) {
  const out = []
  let fenced = false
  for (const line of String(s ?? '').split(/\r?\n/)) {
    if (FENCE.test(line)) fenced = !fenced
    else if (!fenced) out.push(line)
  }
  return out
}

// Only the checkbox and heading lines of a plan file matter; keeping just those
// lets a 20 MB transcript stay small in memory.
function planLines(s) {
  if (typeof s !== 'string' || !/\[[ xX]\]/.test(s)) return undefined
  const lines = proseLines(s).filter(l => CHECKBOX.test(l) || HEADING.test(l))
  return lines.some(l => CHECKBOX.test(l)) ? lines.join('\n') : undefined
}

function slimInput(name, input) {
  const i = input ?? {}
  const size = JSON.stringify(i).length
  switch (name) {
    case 'Agent':
    case 'Task':
      return { subagent_type: i.subagent_type, description: short(i.description, 120), background: i.run_in_background === true, size }
    case 'Skill':
      return { skill: i.skill, args: short(i.args, 120), size }
    case 'Write':
      return { file_path: i.file_path, plan: planLines(i.content), size }
    case 'Edit':
      return { file_path: i.file_path, plan: planLines(i.new_string), size }
    case 'MultiEdit':
      return { file_path: i.file_path, plan: planLines((i.edits ?? []).map(e => e?.new_string ?? '').join('\n')), size }
    case 'Workflow': {
      const named = /name:\s*['"]([^'"]+)['"]/.exec(i.script ?? '')
      return { name: i.name ?? named?.[1], size }
    }
    case 'Bash':
    case 'PowerShell':
      return { summary: short(i.description || i.command, 90), size }
    default:
      return { summary: short(i.file_path ?? i.pattern ?? i.path ?? i.url ?? i.query ?? i.description ?? '', 90), size }
  }
}

// keep: 'text' keeps the whole text (what a person typed), 'head' its start
// (Claude's progress notes, for step titles), anything else its length alone.
function slimBlock(b, keep) {
  if (b?.type === 'text') {
    const text = b.text ?? ''
    if (keep === 'text') return { type: 'text', text }
    return keep === 'head' ? { type: 'text', len: text.length, head: text.slice(0, NOTE_HEAD) } : { type: 'text', len: text.length }
  }
  if (b?.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: slimInput(b.name, b.input) }
  if (b?.type === 'tool_result') {
    const text = textOf(b.content)
    return { type: 'tool_result', tool_use_id: b.tool_use_id, is_error: b.is_error === true, len: text.length, head: text.slice(0, 300) }
  }
  return undefined
}

// What one hook run put into the context. A hook answering JSON hands it over as
// hookSpecificOutput.additionalContext (on any event); plain stdout counts only on
// SessionStart and UserPromptSubmit. The aggregate hook_additional_context record
// repeats the JSON part for all hooks at once, so it is not counted again.
function injectedLen(a) {
  const out = String(a.stdout ?? '').trim()
  if (out.startsWith('{')) {
    try {
      const ctx = JSON.parse(out)?.hookSpecificOutput?.additionalContext
      return typeof ctx === 'string' ? ctx.length : 0
    } catch {
      // not JSON after all: falls through to plain stdout
    }
  }
  return /^(SessionStart|UserPromptSubmit)/.test(a.hookName ?? '') ? textOf(a.content).length : 0
}

// Keys that describe a record rather than carry what the model reads.
const META_KEYS = new Set(['type', 'uuid', 'parentUuid', 'sessionId', 'timestamp', 'cwd', 'version', 'gitBranch', 'toolUseID', 'hookName', 'hookEvent', 'command', 'durationMs', 'exitCode', 'stderr'])

// Characters of the strings an attachment carries: about what it adds to the context.
function leafChars(v) {
  if (typeof v === 'string') return v.length
  if (Array.isArray(v)) return v.reduce((n, x) => n + leafChars(x), 0)
  if (v && typeof v === 'object') return Object.entries(v).reduce((n, [k, x]) => n + (META_KEYS.has(k) ? 0 : leafChars(x)), 0)
  return 0
}

function slimAttachment(a) {
  switch (a?.type) {
    case 'skill_listing':
      return { type: a.type, content: a.content, isInitial: a.isInitial, names: a.names, chars: String(a.content ?? '').length }
    case 'agent_listing_delta':
      return { type: a.type, addedTypes: a.addedTypes, addedLines: a.addedLines, removedTypes: a.removedTypes, chars: leafChars(a.addedLines) }
    case 'mcp_instructions_delta': {
      const blockLens = (a.addedBlocks ?? []).map(x => String(x).length)
      return { type: a.type, addedNames: a.addedNames, blockLens, removedNames: a.removedNames, chars: blockLens.reduce((n, x) => n + x, 0) }
    }
    case 'deferred_tools_delta':
      return { type: a.type, addedNames: a.addedNames, removedNames: a.removedNames, chars: leafChars(a.addedNames) }
    // The schemas ToolSearch just loaded (its result itself only names them).
    case 'deferred_tools_record': {
      const schemas = (a.entries ?? []).filter(e => e?.name).map(e => ({ name: e.name, len: JSON.stringify({ description: e.description, input_schema: e.input_schema }).length }))
      return { type: a.type, schemas, chars: schemas.reduce((n, s) => n + s.len, 0) }
    }
    case 'hook_success':
    case 'hook_non_blocking_error':
    case 'async_hook_response': {
      const len = injectedLen(a)
      return { type: a.type, hookName: a.hookName, hookEvent: a.hookEvent, command: a.command, injectedLen: len, chars: len }
    }
    // The aggregate of the hooks' JSON context: already counted on each hook.
    case 'hook_additional_context':
      return undefined
    // What the first request carried besides the messages: the system prompt and the tool schemas.
    case 'prompt_snapshot':
      return { type: a.type, chars: (a.systemPrompt ?? []).join('').length + (a.tools ? JSON.stringify(a.tools).length : 0) }
    default:
      return a?.type ? { type: a.type, chars: leafChars(a) } : undefined
  }
}

// Keeps what the model reads and drops the rest (tool output bodies, file
// snapshots, thinking). Returns undefined for records nothing here uses.
function slim(r) {
  if (!r || typeof r !== 'object') return undefined
  const base = { type: r.type, timestamp: r.timestamp, isSidechain: r.isSidechain === true }
  switch (r.type) {
    case 'assistant': {
      const m = r.message ?? {}
      const content = (Array.isArray(m.content) ? m.content : []).map(b => slimBlock(b, 'head')).filter(Boolean)
      return { ...base, message: { id: m.id ?? r.requestId ?? r.uuid, model: m.model, usage: m.usage, stop_reason: m.stop_reason, content } }
    }
    case 'user': {
      const m = r.message ?? {}
      // A plugin's prompt sent "as the user" (/track <task>) reads as one the person typed.
      const origin = r.origin?.kind === 'plugin' && r.origin.asUser === true ? 'human' : r.origin?.kind
      const human = origin === 'human' || (r.origin == null && !r.isMeta && !r.toolUseResult)
      const raw = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : Array.isArray(m.content) ? m.content : []
      const content = raw.map(b => slimBlock(b, human && !r.isMeta ? 'text' : 'len')).filter(Boolean)
      const tur = r.toolUseResult
      return {
        ...base,
        isMeta: r.isMeta === true,
        version: r.version,
        cwd: r.cwd,
        origin,
        sourceToolUseID: r.sourceToolUseID,
        toolUseResult: tur && typeof tur === 'object' ? { status: tur.status, agentId: tur.agentId, resolvedModel: tur.resolvedModel } : undefined,
        message: { content },
      }
    }
    case 'attachment': {
      const a = slimAttachment(r.attachment)
      return a ? { ...base, attachment: a } : undefined
    }
    case 'system':
      return { ...base, subtype: r.subtype }
    case 'queue-operation':
      return { ...base, operation: r.operation, head: String(r.content ?? '').slice(0, 200) }
    case 'ai-title':
      return { type: r.type, aiTitle: r.aiTitle }
    case 'last-prompt':
      return { type: r.type, lastPrompt: short(r.lastPrompt, 200) }
    case 'cost-state':
      return { type: r.type, totalCostUSD: r.totalCostUSD, modelUsage: r.modelUsage }
    default:
      return undefined
  }
}

// ---- tokens --------------------------------------------------------------

// fresh = input + cache writes + output: the new work. total adds the cached
// context re-read on every request, which dwarfs everything else in a long session.
// burn: the share of the 5h plan window, in percent, spread onto requests by limitBurn.
const ZERO = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, fresh: 0, total: 0, requests: 0, burn: 0 })

// Each streamed content block repeats its message's usage, so one per message id.
function usageEvents(records, agent) {
  const byId = new Map()
  for (const r of records) {
    if (r.type !== 'assistant' || !r.message?.usage) continue
    byId.set(r.message.id, r)
  }
  return [...byId.values()].map(r => {
    const u = r.message.usage
    const input = u.input_tokens ?? 0
    const cacheWrite = u.cache_creation_input_tokens ?? 0
    const cacheRead = u.cache_read_input_tokens ?? 0
    const output = u.output_tokens ?? 0
    return { t: time(r) ?? 0, agent, model: r.message.model, input, cacheWrite, cacheRead, output, context: input + cacheWrite + cacheRead }
  })
}

function sum(events) {
  const s = ZERO()
  for (const e of events) {
    s.input += e.input
    s.cacheWrite += e.cacheWrite
    s.cacheRead += e.cacheRead
    s.output += e.output
    s.requests += 1
    s.burn += e.burn ?? 0
  }
  s.fresh = s.input + s.cacheWrite + s.output
  s.total = s.fresh + s.cacheRead
  return s
}

const within = (events, from, to) => events.filter(e => e.t > from && e.t <= to)
// A step that starts at a progress note owns the request that wrote it.
const startingAt = (events, from, to) => events.filter(e => e.t >= from && e.t < to)

// ---- plan limits ---------------------------------------------------------

// What a request weighs against the plan window: cached re-reads cost about a tenth.
const weight = e => e.input + e.cacheWrite + e.output + e.cacheRead / 10

/**
 * Spreads the 5h window's growth onto this session's requests. Readings come
 * from the mod's history.jsonl, one per turn from every session; the rise from
 * one reading to the next is this session's when the later reading is its own,
 * and is split over its requests in between by weight. Every sum() then carries
 * `burn`, the percent of the 5h window that step, prompt or agent used.
 * Returns this session's figures for the current window.
 */
function limitBurn(history, sessionId, events) {
  const rs = (history ?? []).filter(r => typeof r?.h5 === 'number' && typeof r.at === 'number').sort((a, b) => a.at - b.at)
  if (rs.length === 0) return undefined
  const latest = rs[rs.length - 1]
  let i = 0
  let session = 0
  let sessionInWindow = 0
  let readings = 0
  for (let k = 1; k < rs.length; k++) {
    const a = rs[k - 1]
    const b = rs[k]
    if (b.session !== sessionId) continue
    readings += 1
    // A new resetsAt means the window started over at 0 in between.
    const delta = a.h5Reset && b.h5Reset && a.h5Reset !== b.h5Reset ? b.h5 : b.h5 - a.h5
    if (!(delta > 0)) continue
    while (i < events.length && events[i].t <= a.at) i += 1
    let j = i
    let total = 0
    while (j < events.length && events[j].t <= b.at) total += weight(events[j++])
    if (total <= 0) continue
    for (let x = i; x < j; x++) events[x].burn = (events[x].burn ?? 0) + (delta * weight(events[x])) / total
    session += delta
    if (b.h5Reset === latest.h5Reset) sessionInWindow += delta
  }
  return { now: latest.h5, resetsAt: latest.h5Reset, sessionInWindow, session, readings }
}

// Characters per token for this session: the first request's exact input count
// against the characters of what it carried (system prompt, tool schemas, and
// every message and attachment before it). Falls back to 4 when unmeasurable.
function calibrate(main) {
  const fallback = { charsPerToken: 4, measured: false }
  const first = main.findIndex(r => r.type === 'assistant' && r.message?.usage && !r.isSidechain)
  if (first < 0) return fallback
  const u = main[first].message.usage
  const tokens = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
  // The snapshot that lists the tools may be written after the first reply; it describes the same request.
  const snapshot = main.reduce((n, r) => (r.attachment?.type === 'prompt_snapshot' ? Math.max(n, r.attachment.chars ?? 0) : n), 0)
  if (!tokens || !snapshot) return fallback
  let chars = snapshot
  for (const r of main.slice(0, first)) {
    if (r.type === 'user') chars += (r.message?.content ?? []).reduce((n, b) => n + (b.len ?? (b.text ?? '').length), 0)
    else if (r.attachment && r.attachment.type !== 'prompt_snapshot') chars += r.attachment.chars ?? 0
  }
  const cpt = chars / tokens
  return cpt >= 2.5 && cpt <= 5 ? { charsPerToken: Math.round(cpt * 100) / 100, measured: true, chars, tokens } : fallback
}

// ---- names ---------------------------------------------------------------

function modelLabel(id) {
  if (!id || id === '<synthetic>') return undefined
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(id)
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}` : id
}

function cleanPrompt(text) {
  const s = String(text ?? '')
  const command = /<command-name>\/?([^<]+)<\/command-name>/.exec(s)
  if (command) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(s)?.[1] ?? ''
    return `/${command[1].trim()}${args.trim() ? ` ${args.trim()}` : ''}`
  }
  return s
    .replace(/<pasted_content\b[^>]*>([\s\S]*?)<\/pasted_content[^>]*>/g, (_, body) => ` [pasted: ${short(body, 120)}] `)
    .replace(/<([a-z_-]+)\b[^>]*>[\s\S]*?<\/\1[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function promptText(r) {
  return cleanPrompt((r.message?.content ?? []).filter(b => b.type === 'text').map(b => b.text ?? '').join('\n'))
}

function commandName(r) {
  const raw = (r.message?.content ?? []).map(b => b.text ?? '').join('\n')
  return /<command-name>\/?([^<\s]+)\s*<\/command-name>/.exec(raw)?.[1]
}

function isPrompt(r) {
  if (r.type !== 'user' || r.isMeta || r.isSidechain || r.toolUseResult || r.sourceToolUseID) return false
  if (r.origin !== undefined && r.origin !== 'human') return false
  const blocks = r.message?.content ?? []
  if (blocks.length === 0 || blocks.some(b => b.type === 'tool_result')) return false
  const text = promptText(r)
  return text.length > 0 && !text.startsWith('[Request interrupted')
}

// ---- main-thread state ---------------------------------------------------

const TURN_RECORDS = new Set(['assistant', 'user'])

function sessionState(main, lastActivity, now, anyAgentRunning) {
  const last = [...main].reverse().find(r => TURN_RECORDS.has(r.type) && !r.isMeta)
  const ended = !last || (last.type === 'assistant' && last.message?.stop_reason === 'end_turn')
  if (anyAgentRunning) return 'working'
  if (ended) return 'idle'
  return now - lastActivity > SESSION_STALE ? 'stopped' : 'working'
}

// ---- agents --------------------------------------------------------------

function toolUses(records) {
  const out = []
  for (const r of records) {
    if (r.type !== 'assistant') continue
    for (const b of r.message?.content ?? []) if (b.type === 'tool_use') out.push({ ...b, t: time(r) ?? 0 })
  }
  return out
}

function toolResults(records) {
  const out = new Map()
  for (const r of records) {
    if (r.type !== 'user') continue
    for (const b of r.message?.content ?? []) {
      if (b.type === 'tool_result') out.set(b.tool_use_id, { ...b, t: time(r) ?? 0, status: r.toolUseResult?.status, resolvedModel: r.toolUseResult?.resolvedModel })
    }
  }
  return out
}

// A background agent's report reaches the parent as a queued <agent-message from="id">.
function handedBack(main) {
  const ids = new Set()
  for (const r of main) {
    const m = r.type === 'queue-operation' ? /<agent-message from="([^"]+)"/.exec(r.head ?? '') : undefined
    if (m) ids.add(m[1])
  }
  return ids
}

function agentRow(sub, ctx) {
  const { records, meta = {}, mtime = 0, id } = sub
  const uses = toolUses(records)
  const events = usageEvents(records, id)
  const tokens = sum(events)
  const launch = meta.toolUseId ? (ctx.launches ?? ctx.results).get(meta.toolUseId) : undefined
  const model = events.find(e => e.model && e.model !== '<synthetic>')?.model ?? launch?.resolvedModel
  const work = uses.filter(u => u.name !== 'SubagentHandback')
  const last = work[work.length - 1]
  const firstT = records.map(time).find(t => t !== undefined)
  const lastT = [...records].reverse().map(time).find(t => t !== undefined)

  let state
  if (uses.some(u => u.name === 'SubagentHandback') || ctx.handedBack.has(id)) state = 'done'
  else if (launch && launch.status !== 'async_launched') state = launch.is_error ? 'failed' : 'done'
  else if (ctx.now - mtime < AGENT_STALE) state = 'running'
  else state = 'stopped'

  return {
    id,
    type: meta.agentType ?? 'agent',
    label: meta.description ?? meta.agentType ?? id,
    phase: meta.workflowPhase,
    toolUseId: meta.toolUseId,
    model: modelLabel(model),
    state,
    tokens,
    toolCalls: work.length,
    lastTool: last ? `${last.name}${last.input?.summary ? ` · ${last.input.summary}` : ''}` : undefined,
    startedAt: firstT,
    endedAt: state === 'running' ? undefined : lastT,
    events,
  }
}

// The rule this tab watches: at most this many sub-agents in flight at once.
const IN_FLIGHT = 3
const TIMELINE_MAX = 80

/**
 * Every agent's run as a bar on one time axis, the most that ran at once, and
 * the stretches where more than IN_FLIGHT did. Workflow agents count too.
 */
function timeline(agents, now) {
  const bars = agents
    .filter(a => a.startedAt !== undefined)
    .map(a => ({ id: a.id, label: a.label, type: a.type, state: a.state, parent: a.parent, from: a.startedAt, to: Math.max(a.endedAt ?? now, a.startedAt) }))
  if (bars.length === 0) return undefined
  // At one instant an end is counted before a start: back-to-back agents never overlap.
  const points = bars.flatMap(b => [[b.from, 1], [b.to, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let n = 0
  let peak = 0
  let open
  const over = []
  for (const [t, d] of points) {
    n += d
    peak = Math.max(peak, n)
    if (n > IN_FLIGHT) {
      if (!open) open = { from: t, count: n }
      open.count = Math.max(open.count, n)
    } else if (open) {
      over.push({ ...open, to: t })
      open = undefined
    }
  }
  bars.sort((a, b) => a.from - b.from)
  return {
    start: bars[0].from,
    end: Math.max(...bars.map(b => b.to)),
    peak,
    limit: IN_FLIGHT,
    over,
    bars: bars.slice(0, TIMELINE_MAX),
    more: Math.max(0, bars.length - TIMELINE_MAX),
  }
}

// ---- plan files ----------------------------------------------------------

function normal(s) {
  return String(s)
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

const plain = s => String(s).replace(/\*\*|`/g, '').trim()

// "**Title.** the detail" shows the bold part as the step and the rest on hover;
// a label without a bold lead is the whole step.
function stepLabel(label) {
  const m = /^\*\*(.+?)\*\*\s*[:.]?\s*(.*)$/.exec(label.trim())
  if (!m) return { text: plain(label) }
  const text = plain(m[1]).replace(/[.:]$/, '')
  return m[2] ? { text, detail: plain(m[2]) } : { text }
}

function parsePlan(text) {
  const items = []
  let group
  let open // the item whose wrapped lines are still coming
  for (const line of proseLines(text)) {
    const box = CHECKBOX.exec(line)
    if (box) {
      const { text: label, detail } = stepLabel(box[2])
      open = { group, text: label, detail, key: normal(label), done: box[1] !== ' ' }
      items.push(open)
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      group = plain(h[2])
      open = undefined
    } else if (open && /^\s+\S/.test(line)) {
      open.detail = `${open.detail ? `${open.detail} ` : ''}${plain(line)}`
    } else open = undefined
  }
  for (const i of items) if (i.detail) i.detail = short(i.detail, 400)
  return items
}

// Every successful Write/Edit of a markdown file with checkboxes is a plan
// update; the edit that first shows an item ticked is when that step finished.
// Sub-agents count too: a superpowers implementer ticks the plan it was handed.
function planHistory(threads) {
  const files = new Map()
  for (const { records, results } of threads) {
    for (const u of toolUses(records)) {
      if (!PLAN_TOOLS.has(u.name) || !u.input?.plan || !/\.md$/i.test(u.input.file_path ?? '')) continue
      if (results.get(u.id)?.is_error) continue
      const path = u.input.file_path
      const f = files.get(path) ?? { path, firstAt: u.t, lastAt: u.t, checkedAt: new Map(), lastWrite: undefined }
      f.firstAt = Math.min(f.firstAt, u.t)
      f.lastAt = Math.max(f.lastAt, u.t)
      for (const item of parsePlan(u.input.plan)) {
        if (item.done && !(f.checkedAt.get(item.key) <= u.t)) f.checkedAt.set(item.key, u.t)
      }
      if (u.name === 'Write' && !(f.lastWriteAt > u.t)) {
        f.lastWrite = u.input.plan
        f.lastWriteAt = u.t
      }
      files.set(path, f)
    }
  }
  return files
}

function planSteps(history, diskText, allEvents, agentsById, now, working) {
  const items = parsePlan(diskText ?? history.lastWrite ?? '')
  if (items.length === 0) return undefined
  const steps = items.map(i => ({ group: i.group, text: i.text, detail: i.detail, state: i.done ? 'done' : 'pending', at: i.done ? history.checkedAt.get(i.key) : undefined }))
  // Windows run between tick times, in the order the ticks happened.
  const ticked = steps.filter(s => s.at !== undefined).sort((a, b) => a.at - b.at)
  let from = history.firstAt
  for (const s of ticked) {
    s.from = from
    s.to = s.at
    from = Math.max(from, s.at)
  }
  const next = steps.find(s => s.state === 'pending')
  if (next) {
    next.state = working ? 'running' : 'next'
    next.from = from
    next.to = now
  }
  for (const s of steps) {
    if (s.from === undefined) continue
    const ev = within(allEvents, s.from, s.to)
    s.tokens = sum(ev)
    s.agents = whoWorked(ev, agentsById)
    delete s.at
  }
  const done = steps.filter(s => s.state === 'done').length
  return { path: history.path, external: history.external === true, done, total: steps.length, steps }
}

// ---- steps from progress notes -------------------------------------------

function firstSentence(text) {
  const line = String(text ?? '')
    .split(/\r?\n/)
    .map(l => l.replace(/^\s*(?:[-*+>]|#{1,6}|\d+[.)])\s+/, '').replace(/[*_`]/g, '').trim())
    .find(Boolean)
  if (!line) return ''
  // A sentence ends at . ! or ? before a space; a colon only where the line ends ("Next, the tests:").
  const m = /^(.+?[.!?])(?:\s|$)/.exec(line)
  return short((m ? m[1] : line).replace(/[.:]$/, ''), 100)
}

const ACTIVITY = [
  [n => n === 'Read', k => `read ${k} file${k > 1 ? 's' : ''}`],
  [n => n === 'Edit' || n === 'MultiEdit' || n === 'NotebookEdit', k => `edited ${k} file${k > 1 ? 's' : ''}`],
  [n => n === 'Write', k => `wrote ${k} file${k > 1 ? 's' : ''}`],
  [n => n === 'Bash' || n === 'PowerShell', k => `ran ${k} command${k > 1 ? 's' : ''}`],
  [n => n === 'Grep' || n === 'Glob', k => `searched ${k} time${k > 1 ? 's' : ''}`],
  [n => n === 'Agent' || n === 'Task', k => `started ${k} agent${k > 1 ? 's' : ''}`],
  [n => n === 'Skill', k => `loaded ${k} skill${k > 1 ? 's' : ''}`],
  [n => n === 'WebFetch' || n === 'WebSearch', k => `fetched ${k} page${k > 1 ? 's' : ''}`],
  [n => n === 'ToolSearch', k => `loaded tools${k > 1 ? ` ${k} times` : ''}`],
  [n => n.startsWith('mcp__'), k => `${k} MCP call${k > 1 ? 's' : ''}`],
]

// "Read 6 files · ran 2 commands": what a stretch of tool calls did, biggest first.
function activity(uses) {
  const counts = new Map()
  for (const u of uses) {
    const i = ACTIVITY.findIndex(([match]) => match(u.name))
    const key = i >= 0 ? i : u.name
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const parts = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key, k]) => (typeof key === 'number' ? ACTIVITY[key][1](k) : `${key} ×${k}`))
  if (counts.size > 3) parts.push('more')
  const s = parts.join(' · ')
  return s ? `${s[0].toUpperCase()}${s.slice(1)}` : ''
}

/**
 * Steps when there is no checklist: each progress note Claude writes between
 * tool calls starts one, titled by its first sentence, and runs until the next
 * note or prompt. A turn's tool calls before any note form an activity step
 * ("Read 3 files · ran 1 command"); a turn with no tool calls is one step, its
 * reply. Notes shorter than NOTE_MIN join the step before them.
 */
function autoSteps(main, allEvents, agentsById, now, state) {
  const steps = []
  let turn // { text, at, steps, note }
  const closeTurn = () => {
    if (turn && turn.steps.length === 0 && turn.note) {
      turn.steps.push({ kind: 'reply', text: firstSentence(turn.note.head) || 'Replied', detail: short(turn.note.head, NOTE_HEAD), from: turn.at, uses: [] })
    }
    if (turn) steps.push(...turn.steps.map(s => ({ ...s, group: turn.text, turnEnd: turn.end })))
  }
  for (const r of main) {
    if (isPrompt(r)) {
      if (turn) turn.end = time(r)
      closeTurn()
      turn = { text: short(promptText(r), 90), at: time(r) ?? 0, steps: [], note: undefined, pending: undefined }
      continue
    }
    if (!turn || r.type !== 'assistant' || r.isSidechain) continue
    const t = time(r) ?? turn.at
    for (const b of r.message?.content ?? []) {
      if (b.type === 'text' && b.head) {
        turn.note = { head: b.head, t }
        // A short note merges: it neither starts a step nor ends the current one.
        if ((b.len ?? b.head.length) >= NOTE_MIN) turn.pending = turn.note
      } else if (b.type === 'tool_use') {
        if (turn.pending) {
          const note = turn.pending
          turn.steps.push({ kind: 'note', text: firstSentence(note.head), detail: short(note.head, NOTE_HEAD), from: note.t, uses: [] })
          turn.pending = undefined
        } else if (turn.steps.length === 0) {
          turn.steps.push({ kind: 'activity', text: '', from: t, uses: [] })
        }
        turn.steps[turn.steps.length - 1].uses.push(b)
        turn.note = undefined
      }
    }
  }
  closeTurn()

  steps.forEach((s, i) => {
    const next = steps[i + 1]
    s.to = Math.min(next ? next.from : now, s.turnEnd ?? now)
    s.activity = activity(s.uses)
    if (s.kind === 'activity') s.text = s.activity || 'Tool calls'
    const ev = startingAt(allEvents, s.from, s.to)
    s.tokens = sum(ev)
    s.agents = whoWorked(ev, agentsById)
    s.state = 'done'
    delete s.uses
    delete s.turnEnd
  })
  const last = steps[steps.length - 1]
  if (last && state !== 'idle') last.state = state === 'working' ? 'running' : 'stopped'
  return { total: steps.length, steps }
}

// The headings of a plan-mode file (prose, no boxes to tick), as an outline.
function outlineOf(file) {
  if (!file?.text) return undefined
  const headings = []
  for (const line of proseLines(file.text)) {
    const h = HEADING.exec(line)
    if (h) headings.push({ level: h[1].length, text: plain(h[2]) })
  }
  if (headings.length === 0) return undefined
  const top = Math.min(...headings.map(h => h.level))
  return { path: file.path, mtime: file.mtime, headings: headings.slice(0, 80).map(h => ({ ...h, level: h.level - top })) }
}

function whoWorked(events, agentsById) {
  const seen = new Map()
  for (const e of events) {
    const a = e.agent === 'main' ? { label: 'main', model: modelLabel(e.model) } : agentsById.get(e.agent)
    const key = e.agent === 'main' ? 'main' : (a?.type ?? e.agent)
    const prev = seen.get(key) ?? { name: key, model: a?.model ?? modelLabel(e.model), fresh: 0, total: 0 }
    prev.fresh += e.input + e.cacheWrite + e.output
    prev.total += e.input + e.cacheWrite + e.cacheRead + e.output
    seen.set(key, prev)
  }
  return [...seen.values()].sort((a, b) => b.fresh - a.fresh)
}

// ---- workflows -----------------------------------------------------------

function workflowRows(workflows, subagents, agentsById) {
  const runs = new Map()
  for (const w of workflows) {
    const j = w.json ?? {}
    const phases = []
    for (const p of j.workflowProgress ?? []) {
      if (p.type === 'workflow_phase') phases.push({ title: p.title, agents: [] })
      if (p.type !== 'workflow_agent') continue
      // An agent belongs to its named phase, or else to the phase announced just before it.
      let phase = p.phaseTitle === undefined ? phases[phases.length - 1] : phases.find(x => x.title === p.phaseTitle)
      if (!phase) phases.push((phase = { title: p.phaseTitle ?? 'Agents', agents: [] }))
      const live = agentsById.get(p.agentId)
      phase.agents.push({
        id: p.agentId,
        label: p.label ?? p.agentType,
        type: p.agentType,
        model: modelLabel(p.model) ?? live?.model,
        state: p.state === 'done' ? 'done' : p.state === 'failed' || p.state === 'error' ? 'failed' : live?.state ?? p.state,
        // Without the agent's own file, the run's figure is all there is.
        tokens: live?.tokens.requests ? live.tokens : { ...ZERO(), fresh: p.tokens ?? 0, total: p.tokens ?? 0 },
        toolCalls: p.toolCalls ?? live?.toolCalls,
        lastTool: p.lastToolName ? `${p.lastToolName}${p.lastToolSummary ? ` · ${p.lastToolSummary}` : ''}` : live?.lastTool,
      })
    }
    runs.set(w.runId, { runId: w.runId, name: j.workflowName ?? w.runId, status: j.status, phases, reportedTokens: j.totalTokens })
  }
  // A run still in flight may have no state file yet: rebuild it from its agents' meta.
  const stated = new Set([...runs.values()].filter(r => r.phases.length).map(r => r.runId))
  for (const s of subagents) {
    if (!s.workflowRun || stated.has(s.workflowRun)) continue
    const run = runs.get(s.workflowRun) ?? { runId: s.workflowRun, name: s.workflowRun, status: 'running', phases: [] }
    const a = agentsById.get(s.id)
    const title = a.phase ?? 'Agents'
    let phase = run.phases.find(p => p.title === title)
    if (!phase) run.phases.push((phase = { title, agents: [] }))
    phase.agents.push(a)
    runs.set(s.workflowRun, run)
  }
  for (const run of runs.values()) {
    const all = run.phases.flatMap(p => p.agents)
    run.tokens = sum([])
    for (const a of all) for (const k of Object.keys(run.tokens)) run.tokens[k] += a.tokens?.[k] ?? 0
    run.done = all.filter(a => a.state === 'done').length
    run.total = all.length
    if (run.status === 'running' && all.length && all.every(a => a.state === 'done')) run.status = 'completed'
    for (const p of run.phases) {
      p.state = p.agents.some(a => a.state === 'running') ? 'running' : p.agents.length && p.agents.every(a => a.state === 'done') ? 'done' : 'pending'
    }
  }
  return [...runs.values()]
}

// ---- plugins and skills --------------------------------------------------

// One entry per "- name: description" line; a description that wraps keeps its
// continuation lines. With the listing's own names, a wrapped line that happens
// to start with "- " is not mistaken for a new skill.
function listingEntries(content, names) {
  const known = Array.isArray(names) && names.length ? new Set(names) : undefined
  const entries = new Map()
  let current
  for (const line of String(content ?? '').split(/\r?\n/)) {
    const m = /^- (\S+?)(?::\s|$|\s)/.exec(line)
    if (m && (!known || known.has(m[1].replace(/:$/, '')))) {
      current = m[1].replace(/:$/, '')
      entries.set(current, line)
    } else if (current && line.trim()) entries.set(current, `${entries.get(current)}\n${line}`)
  }
  return entries
}

function mcpServerOfTool(name) {
  const m = /^mcp__(.+?)__/.exec(name)
  return m?.[1]
}

// How each kind of source leaves the context, for the row's hint.
const DROP = {
  plugin: 'switch it off: /route to a profile without it, then /reload-plugins',
  mcp: 'disable the server in /mcp (or the claude.ai connector settings)',
  user: 'move the skill out of ~/.claude/skills to stop listing it',
  project: "this repo's own skills and agents; they load only here",
  account: 'claude.ai account skills; not switchable from Claude Code',
  builtin: "Claude Code's own; not switchable",
  hooks: 'hooks from your settings',
}

// Instructions name a server "claude.ai Claude Docs"; its tools say mcp__claude_ai_Claude_Docs__.
const mcpKey = server => String(server ?? '').replace(/[^A-Za-z0-9-]/g, '_')

/**
 * Who carried what into the context, and who was actually used.
 * lookup: { skill(name), agent(type), hook(command), mcp(server) } each -> { key, label, kind }
 */
function sourceRows(main, ctx, lookup) {
  const cpt = ctx.charsPerToken ?? 4
  const tok = s => Math.ceil(String(s ?? '').length / cpt)
  const tokLen = n => Math.ceil((n ?? 0) / cpt)
  const rows = new Map()
  const row = src => {
    const k = src.key
    if (!rows.has(k)) {
      rows.set(k, {
        key: k,
        label: src.label,
        kind: src.kind,
        switchable: src.kind === 'plugin' || src.kind === 'mcp',
        listing: 0,
        items: new Map(),
        hookRuns: 0,
        hookInjected: 0,
        invoked: 0,
        onDemand: 0,
        agentTokens: 0,
        uses: 0,
        subResent: 0,
        subAgents: new Set(),
        active: [],
        lastHook: 0,
      })
    }
    return rows.get(k)
  }
  const item = (r, name, kind) => {
    if (!r.items.has(name)) r.items.set(name, { name, kind, listing: 0, subResent: 0, uses: 0, tokens: 0, active: false })
    return r.items.get(name)
  }
  // Active right now: doing work at this moment, not merely loaded. Each reason
  // is shown on hover, so the green dot always says why it is green.
  const activate = (r, it, why) => {
    if (!r.active.includes(why)) r.active.push(why)
    if (it) it.active = true
  }
  const thisTurn = t => ctx.mainWorking && t >= ctx.turnStart

  // What one thread has loaded: the latest listing line for each skill, agent and MCP server.
  const loadedIn = records => {
    const skills = new Map()
    const agents = new Map()
    const mcpBlocks = new Map()
    const deferred = new Set()
    for (const r of records) {
      const a = r.attachment
      if (!a) continue
      if (a.type === 'skill_listing') {
        if (a.isInitial) skills.clear()
        for (const [name, line] of listingEntries(a.content, a.names)) skills.set(name, line)
      } else if (a.type === 'agent_listing_delta') {
        for (const t of a.removedTypes ?? []) agents.delete(t)
        ;(a.addedTypes ?? []).forEach((t, i) => agents.set(t, a.addedLines?.[i] ?? t))
      } else if (a.type === 'mcp_instructions_delta') {
        for (const n of a.removedNames ?? []) mcpBlocks.delete(n)
        ;(a.addedNames ?? []).forEach((n, i) => mcpBlocks.set(n, a.blockLens?.[i] ?? 0))
      } else if (a.type === 'deferred_tools_delta') {
        for (const n of a.removedNames ?? []) deferred.delete(n)
        for (const n of a.addedNames ?? []) deferred.add(n)
      }
    }
    return { skills, agents, mcpBlocks, deferred }
  }
  // Hands each loaded item's per-request cost to `onto`, under the source that ships it.
  const charge = ({ skills, agents, mcpBlocks, deferred }, onto) => {
    for (const [name, line] of skills) {
      const r = row(lookup.skill(name))
      onto(r, item(r, name, 'skill'), tok(line))
    }
    for (const [type, line] of agents) {
      const r = row(BUILTIN_AGENTS.has(type) ? { key: 'builtin', label: 'Built-in', kind: 'builtin' } : lookup.agent(type))
      onto(r, item(r, type, 'agent'), tok(line))
    }
    for (const [server, len] of mcpBlocks) {
      const r = row(lookup.mcp(mcpKey(server)))
      onto(r, item(r, `${server} (instructions)`, 'mcp'), tokLen(len))
    }
    for (const name of deferred) {
      const server = mcpServerOfTool(name)
      if (!server) continue
      const r = row(lookup.mcp(mcpKey(server)))
      onto(r, item(r, server, 'mcp'), tok(`${name}\n`))
    }
  }
  // The main thread's listings ride along on each of its requests...
  charge(loadedIn(main), (r, it, cost) => {
    r.listing += cost
    it.listing += cost
  })
  // ...and each sub-agent carries its own copy on each of its own requests.
  for (const s of ctx.subs ?? []) {
    if (!s.requests) continue
    charge(loadedIn(s.records), (r, it, cost) => {
      r.subResent += cost * s.requests
      it.subResent += cost * s.requests
      r.subAgents.add(s.id)
    })
  }

  // Hooks: every run, and what each injected into the context.
  for (const r of main) {
    const a = r.attachment
    if (!a || !['hook_success', 'hook_non_blocking_error', 'async_hook_response'].includes(a.type)) continue
    const h = row(lookup.hook(a.command))
    const injected = tokLen(a.injectedLen)
    h.hookRuns += 1
    h.hookInjected += injected
    const it = item(h, `hook ${a.hookName ?? ''}`.trim(), 'hook')
    it.uses += 1
    it.tokens += injected
    const t = time(r) ?? 0
    if (ctx.now - t < HOOK_ACTIVE) it.active = true
    h.lastHook = Math.max(h.lastHook, t)
  }

  // What was used: skill calls (and the body each loaded), agents, MCP calls, slash commands.
  const metaBySource = new Map()
  for (const r of main) {
    if (r.type === 'user' && r.isMeta && r.sourceToolUseID) {
      const len = (r.message?.content ?? []).reduce((n, b) => n + (b.len ?? (b.text ?? '').length), 0)
      metaBySource.set(r.sourceToolUseID, (metaBySource.get(r.sourceToolUseID) ?? 0) + len)
    }
  }
  for (const u of toolUses(main)) {
    if (u.name === 'Skill' && u.input?.skill) {
      const r = row(lookup.skill(u.input.skill))
      const body = tokLen(metaBySource.get(u.id))
      r.uses += 1
      r.invoked += body
      const it = item(r, u.input.skill, 'skill')
      it.uses += 1
      it.tokens += body
      if (thisTurn(u.t)) activate(r, it, `skill ${u.input.skill} in use this prompt`)
    } else if ((u.name === 'Agent' || u.name === 'Task') && u.input?.subagent_type) {
      const type = u.input.subagent_type
      const r = row(BUILTIN_AGENTS.has(type) ? { key: 'builtin', label: 'Built-in', kind: 'builtin' } : lookup.agent(type))
      const sub = ctx.agents.find(a => a.toolUseId === u.id)
      const t = sub?.tokens.fresh ?? 0
      r.uses += 1
      r.agentTokens += t
      const it = item(r, type, 'agent')
      it.uses += 1
      it.tokens += t
      // Just launched: no file of its own yet and no answer back.
      const starting = !sub && !ctx.results.has(u.id) && ctx.mainWorking
      if (sub?.state === 'running' || starting) activate(r, it, `agent ${type} running`)
    } else if (u.name.startsWith('mcp__')) {
      const server = mcpServerOfTool(u.name)
      const r = row(lookup.mcp(mcpKey(server)))
      const t = tokLen((u.input?.size ?? 0) + (ctx.results.get(u.id)?.len ?? 0))
      const tool = u.name.replace(/^mcp__.+?__/, '')
      r.uses += 1
      r.invoked += t
      const it = item(r, tool, 'mcp')
      it.uses += 1
      it.tokens += t
      if (ctx.mainWorking && !ctx.results.has(u.id)) activate(r, it, `${tool} call in flight`)
      else if (thisTurn(u.t)) activate(r, it, `${tool} called this prompt`)
    }
  }
  // A sub-agent's own skill and MCP calls are uses of their source too.
  for (const s of ctx.subs ?? []) {
    const results = toolResults(s.records)
    for (const u of toolUses(s.records)) {
      if (u.name === 'Skill' && u.input?.skill) {
        const r = row(lookup.skill(u.input.skill))
        r.uses += 1
        item(r, u.input.skill, 'skill').uses += 1
      } else if (u.name.startsWith('mcp__')) {
        const r = row(lookup.mcp(mcpKey(mcpServerOfTool(u.name))))
        const t = tokLen((u.input?.size ?? 0) + (results.get(u.id)?.len ?? 0))
        r.uses += 1
        r.invoked += t
        const it = item(r, u.name.replace(/^mcp__.+?__/, ''), 'mcp')
        it.uses += 1
        it.tokens += t
      }
    }
  }
  // Tool schemas ToolSearch loads join the conversation: a cost on use, charged
  // to the server whose tools they are (Claude Code's own deferred tools to Built-in).
  for (const records of [main, ...(ctx.subs ?? []).map(s => s.records)]) {
    for (const rec of records) {
      for (const sc of rec.attachment?.type === 'deferred_tools_record' ? rec.attachment.schemas ?? [] : []) {
        const server = mcpServerOfTool(sc.name)
        const r = row(server ? lookup.mcp(mcpKey(server)) : { key: 'builtin', label: 'Built-in', kind: 'builtin' })
        const t = tokLen(sc.len)
        r.invoked += t
        r.onDemand += t
        item(r, server ? sc.name.replace(/^mcp__.+?__/, '') : sc.name, server ? 'mcp' : 'tool').tokens += t
      }
    }
  }
  for (const r of main) {
    const name = isPrompt(r) ? commandName(r) : undefined
    if (!name) continue
    const src = lookup.skill(name)
    // /clear, /usage and friends are the CLI's own, not a skill anyone loaded.
    if (src.kind === 'builtin') continue
    row(src).uses += 1
    item(row(src), name, 'command').uses += 1
  }
  // Workflow agents count for whoever ships the agent type.
  for (const w of ctx.workflows) {
    for (const a of w.phases.flatMap(p => p.agents)) {
      if (!a.type) continue
      const r = row(BUILTIN_AGENTS.has(a.type) ? { key: 'builtin', label: 'Built-in', kind: 'builtin' } : lookup.agent(a.type))
      r.uses += 1
      r.agentTokens += a.tokens?.fresh ?? 0
      const it = item(r, a.type, 'agent')
      it.uses += 1
      it.tokens += a.tokens?.fresh ?? 0
      if (a.state === 'running') activate(r, it, `agent ${a.type} running in ${w.name}`)
    }
  }

  const requests = ctx.mainRequests
  const out = [...rows.values()].map(r => {
    const used = r.uses > 0
    const verdict = used ? 'used' : r.hookRuns > 0 ? 'hooks' : r.listing > 0 ? 'unused' : 'idle'
    const hookAge = ctx.now - r.lastHook
    if (r.lastHook && hookAge < HOOK_ACTIVE) activate(r, undefined, `hook ran ${Math.max(0, Math.round(hookAge / 1000))}s ago`)
    return {
      key: r.key,
      label: r.label,
      kind: r.kind,
      switchable: r.switchable,
      drop: DROP[r.kind],
      verdict,
      perRequest: r.listing,
      resent: r.listing * requests + r.subResent,
      subResent: r.subResent,
      subAgents: r.subAgents.size,
      hookRuns: r.hookRuns,
      hookInjected: r.hookInjected,
      invoked: r.invoked,
      onDemand: r.onDemand,
      agentTokens: r.agentTokens,
      uses: r.uses,
      active: r.active,
      items: [...r.items.values()].sort((a, b) => b.active - a.active || b.uses - a.uses || b.tokens - a.tokens || b.listing - a.listing || b.subResent - a.subResent),
    }
  })
  // Unused plugins: the router profile that leaves each out and keeps what this session used.
  if (ctx.router) for (const r of out) if (r.kind === 'plugin' && r.verdict === 'unused') r.route = suggestRoute(ctx.router, r.label, out)
  // Active ones on top, then the ones worth switching off.
  const order = { unused: 0, hooks: 1, used: 2, idle: 3 }
  out.sort((a, b) => (b.active.length > 0) - (a.active.length > 0) || order[a.verdict] - order[b.verdict] || b.perRequest - a.perRequest || b.agentTokens - a.agentTokens)
  const wasted = out.filter(r => r.verdict === 'unused' && r.switchable)
  return {
    activeNames: out.filter(r => r.active.length).map(r => r.label),
    rows: out,
    unusedPerRequest: wasted.reduce((n, r) => n + r.perRequest, 0),
    unusedResent: wasted.reduce((n, r) => n + r.resent, 0),
    unusedNames: wasted.map(r => r.label),
    subRequests: (ctx.subs ?? []).reduce((n, s) => n + (s.requests ?? 0), 0),
  }
}

/**
 * The router profile to switch to so `plugin` drops out: of the profiles that
 * leave it out, the one that keeps the most plugins this session used, then
 * drops the most of the unused ones, then is the smallest. router: { pinned,
 * profiles: [{ name, plugins }] }, plugin names without their marketplace.
 */
function suggestRoute(router, plugin, rows) {
  const used = rows.filter(r => r.kind === 'plugin' && (r.verdict === 'used' || r.verdict === 'hooks')).map(r => r.label)
  const unused = rows.filter(r => r.kind === 'plugin' && r.verdict === 'unused').map(r => r.label)
  const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
  let best
  for (const p of router.profiles) {
    if (!Array.isArray(p.plugins)) continue
    const on = new Set([...p.plugins, ...router.pinned])
    if (on.has(plugin)) continue
    const score = [used.filter(u => on.has(u)).length, unused.filter(u => !on.has(u)).length, -on.size]
    if (!best || compare(score, best.score) > 0) best = { profile: p.name, score, loses: used.filter(u => !on.has(u)) }
  }
  return best ? { profile: best.profile, command: `/route ${best.profile}`, loses: best.loses } : undefined
}

// ---- format drift --------------------------------------------------------

/**
 * What this tab relies on in a transcript and did not find. A newer Claude
 * Code that renames a field would otherwise show zeros as if they were true.
 */
function driftWarnings(main, subagents) {
  const out = []
  const replies = main.filter(r => r.type === 'assistant' && !r.isSidechain)
  if (replies.length && !replies.some(r => r.message?.usage)) {
    out.push('No request in this transcript carries usage figures, so every token count reads 0.')
  }
  const turns = main.filter(r => r.type === 'assistant' || r.type === 'user')
  if (turns.length && !turns.some(r => time(r) !== undefined)) out.push('No record carries a timestamp, so steps, prompts and timings cannot be placed.')
  if (replies.length > 5 && !main.some(isPrompt)) out.push('No typed prompt was recognised, so the prompt list and turn states may be wrong.')
  if (replies.length > 5 && !main.some(r => r.attachment?.type === 'skill_listing' || r.attachment?.type === 'agent_listing_delta')) {
    out.push('No skill or agent listing was found, so what plugins cost per request cannot be measured.')
  }
  const silent = subagents.filter(s => s.records.some(r => r.type === 'assistant') && !s.records.some(r => r.type === 'assistant' && r.message?.usage)).length
  if (silent) out.push(`${silent} sub-agent transcript${silent > 1 ? 's have' : ' has'} requests without usage figures.`)
  if (subagents.length && subagents.every(s => !s.meta?.agentType)) out.push('No sub-agent has a .meta.json, so agent types and their launches cannot be matched.')
  return out
}

// ---- the whole tab -------------------------------------------------------

/**
 * input: {
 *   now, sessionId,
 *   main: slim records of the session transcript,
 *   subagents: [{ id, meta, records, mtime, workflowRun? }],
 *   workflows: [{ runId, json }],
 *   planTexts: { [path]: current file text on disk },
 *   diskPlans: [{ path, mtime, text }]: superpowers plans under the project, whoever wrote them,
 *   planModeFile: { path, mtime, text }: the newest ~/.claude/plans/*.md,
 *   history: [{ at, session, h5, h5Reset, d7, d7Reset, usd }]: the mod's plan-limit readings,
 *   lookup: see sourceRows,
 * }
 */
function buildModel(input) {
  const { now, main, subagents = [], workflows = [], planTexts = {}, lookup } = input
  const results = toolResults(main)
  // An agent another agent started gets its answer in that agent's transcript, not the main one.
  const launches = new Map(results)
  const parentOf = new Map()
  for (const s of subagents) {
    for (const [id, r] of toolResults(s.records)) launches.set(id, r)
    for (const u of toolUses(s.records)) if (u.name === 'Agent' || u.name === 'Task') parentOf.set(u.id, s.id)
  }
  const ctx = { now, results, launches, handedBack: handedBack(main), agents: [], workflows: [], mainRequests: 0 }

  const mainEvents = usageEvents(main.filter(r => !r.isSidechain), 'main')
  ctx.mainRequests = mainEvents.length
  const agents = subagents.map(s => agentRow(s, ctx))
  for (const a of agents) a.parent = a.toolUseId ? parentOf.get(a.toolUseId) : undefined
  ctx.agents = agents
  const agentsById = new Map(agents.map(a => [a.id, a]))
  const allEvents = [...mainEvents, ...agents.flatMap(a => a.events)].sort((a, b) => a.t - b.t)
  // Burn lands on the events before any step, prompt or agent sums them.
  const limits = limitBurn(input.history, input.sessionId, allEvents)
  if (limits) for (const a of agents) a.tokens = sum(a.events)
  const calibration = calibrate(main)
  ctx.charsPerToken = calibration.charsPerToken
  ctx.subs = subagents.map(s => ({ id: s.id, records: s.records, requests: agentsById.get(s.id)?.tokens.requests ?? 0 }))
  ctx.router = input.router

  // A loop, not Math.max(...times): a long session has more records than the call stack allows arguments.
  let lastActivity = 0
  let startedAt
  for (const r of [main, ...subagents.map(s => s.records)].flat()) {
    const t = time(r)
    if (t === undefined) continue
    if (t > lastActivity) lastActivity = t
    if (startedAt === undefined || t < startedAt) startedAt = t
  }
  const anyRunning = agents.some(a => a.state === 'running')
  const state = sessionState(main, lastActivity, now, anyRunning)
  const working = state === 'working'

  // Turns: each prompt you typed runs until the next one.
  const prompts = main.filter(isPrompt)
  // The main thread itself mid-turn (a background agent alone does not count).
  ctx.mainWorking = sessionState(main, lastActivity, now, false) === 'working'
  ctx.turnStart = prompts.length ? time(prompts[prompts.length - 1]) ?? Infinity : Infinity
  const uses = toolUses(main)
  const turns = prompts.map((p, i) => {
    const from = time(p) ?? 0
    const to = i + 1 < prompts.length ? time(prompts[i + 1]) ?? now : now
    const last = i === prompts.length - 1
    const ev = within(allEvents, from, to)
    const spawned = uses.filter(u => (u.name === 'Agent' || u.name === 'Task') && u.t >= from && u.t <= to)
    const skillsUsed = uses.filter(u => u.name === 'Skill' && u.t >= from && u.t <= to).map(u => u.input.skill)
    return {
      text: short(promptText(p), 160),
      at: from,
      state: last ? (working ? 'running' : state === 'stopped' ? 'stopped' : 'done') : 'done',
      tokens: sum(ev),
      agents: whoWorked(ev, agentsById),
      spawned: spawned.map(u => agents.find(a => a.toolUseId === u.id) ?? { label: u.input.description, type: u.input.subagent_type, state: 'unknown' }).map(a => ({ type: a.type, label: a.label, state: a.state })),
      skills: [...new Set(skillsUsed)],
    }
  })

  const wf = workflowRows(workflows, subagents, agentsById)
  ctx.workflows = wf

  // The plan is the markdown checklist this session touched last, preferring a
  // file named like one (plan, tasks, todo, progress, checklist) over, say, a
  // chapter that happens to hold a task list. input.planPath picks another.
  // Superpowers plans on disk join in even when another session wrote them;
  // one that has not moved since well before this session only waits in the list.
  const threads = [{ records: main, results }, ...subagents.map(s => ({ records: s.records, results: toolResults(s.records) }))]
  const history = planHistory(threads)
  // A plan this session only edited was written before it: its first step started
  // with the prompt that set the work going, not at the first tick.
  for (const h of history.values()) {
    if (h.lastWrite !== undefined) continue
    const began = prompts.map(time).filter(t => t !== undefined && t <= h.firstAt).pop()
    if (began !== undefined) h.firstAt = began
  }
  const sameFile = (a, b) => a.toLowerCase().replace(/\//g, '\\') === b.toLowerCase().replace(/\//g, '\\')
  const texts = { ...planTexts }
  for (const d of input.diskPlans ?? []) {
    if (!d.text || parsePlan(d.text).length === 0) continue
    const known = [...history.values()].find(h => sameFile(h.path, d.path))
    if (known) {
      texts[known.path] ??= d.text
      continue
    }
    const stale = (startedAt ?? now) - d.mtime > EXTERNAL_PLAN_WINDOW
    history.set(d.path, { path: d.path, firstAt: startedAt ?? d.mtime, lastAt: d.mtime, checkedAt: new Map(), external: true, stale })
    texts[d.path] = d.text
  }
  const named = h => (h.external || PLAN_NAME.test(h.path.split(/[\\/]/).pop()) ? 1 : 0)
  const histories = [...history.values()].sort((a, b) => (a.stale === true) - (b.stale === true) || named(b) - named(a) || b.lastAt - a.lastAt)
  const chosen = histories.find(h => h.path === input.planPath) ?? histories.find(h => !h.stale)
  const plan = chosen ? planSteps(chosen, texts[chosen.path], allEvents, agentsById, now, working) : undefined
  const otherPlans = histories.filter(h => h !== chosen).map(h => h.path)
  // Plan mode writes prose to ~/.claude/plans/: shown as an outline when it belongs to this session.
  const outline = input.planModeFile && input.planModeFile.mtime >= (startedAt ?? 0) ? outlineOf(input.planModeFile) : undefined

  const totals = sum(allEvents)
  const lastMain = mainEvents[mainEvents.length - 1]
  const byModel = new Map()
  for (const e of allEvents) {
    const k = modelLabel(e.model) ?? 'unknown'
    const m = byModel.get(k) ?? { fresh: 0, total: 0 }
    m.fresh += e.input + e.cacheWrite + e.output
    m.total += e.input + e.cacheWrite + e.cacheRead + e.output
    byModel.set(k, m)
  }
  // Claude Code writes cost-state when a session exits; after a resume it is the
  // figure at that exit, so it is marked stale once newer requests follow it.
  const costAt = main.map(r => r.type).lastIndexOf('cost-state')
  const cost = costAt >= 0 ? main[costAt] : undefined
  const costStale = cost !== undefined && main.slice(costAt + 1).some(r => r.type === 'assistant')
  const title = [...main].reverse().find(r => r.type === 'ai-title')?.aiTitle ?? turns[0]?.text ?? input.sessionId

  return {
    sessionId: input.sessionId,
    title,
    state,
    model: modelLabel(lastMain?.model),
    startedAt,
    lastActivity,
    totals,
    mainTokens: sum(mainEvents),
    agentTokens: sum(agents.flatMap(a => a.events)),
    byModel: [...byModel.entries()].map(([model, t]) => ({ model, ...t })).sort((a, b) => b.fresh - a.fresh),
    contextNow: lastMain?.context,
    limits,
    calibration,
    reported: cost ? { usd: cost.totalCostUSD, models: cost.modelUsage, stale: costStale } : undefined,
    plan,
    otherPlans,
    outline,
    autoSteps: autoSteps(main, allEvents, agentsById, now, state),
    workflows: wf,
    timeline: timeline(agents, now),
    version: [...main].reverse().find(r => r.version)?.version,
    warnings: driftWarnings(main, subagents),
    agents: agents
      .filter(a => !subagents.find(s => s.id === a.id)?.workflowRun)
      .map(({ events, ...a }) => a)
      .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)),
    turns,
    sources: sourceRows(main, ctx, lookup),
  }
}

module.exports = {
  approxTokens,
  mcpKey,
  buildModel,
  cleanPrompt,
  firstSentence,
  listingEntries,
  modelLabel,
  parsePlan,
  planLines,
  slim,
  usageEvents,
  sum,
}
