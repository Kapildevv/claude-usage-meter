// What the Office tab reads. Read-only, all of it on this computer, and no process is started:
//   ~/.claude/sessions/<pid>.json                       the open Claude Code tabs (robot/sources.js)
//   <repository>/.claude/agents/**/*.md                 the header of each agent the repository defines
//   <repository>/.claude/skills/*/SKILL.md              that it is there and when it last changed; it is never opened
//   ~/.claude/projects/<slug>/<session>/subagents/**    each agent's record: its small .meta.json, and the
//                                                       last 128 KB of its transcript while it is unfinished
// No prompt, command, file name or message text is in a snapshot, and so none on the page (story() is for huddle.js): only names (of agents, tools and skills), the short job labels Claude
// Code keeps for its agents, tool names, times, and how many jobs each kind of agent finished today. The parent transcripts (over 100 MB at times) are not
// read whole: 256 KB from the end for the title and how agents ended, once 256 KB from the start for the agent a tab runs as, and for the folders of the
// tabs shown the rest of today, once, backwards to midnight in pieces after the picture is out (catchUp()).
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { pidAlive, readSessions, tabFacts, transcriptFor } = require('../robot/sources.js')

const CLAUDE = path.join(os.homedir(), '.claude')
const TAIL = 128 * 1024
const HEAD = 64 * 1024
const ROLE_HEAD = 256 * 1024
const QUIET = 5 * 60_000 // silent for longer with no tool open: it is gone
const TOOL_MAX = 60 * 60_000 // inside one tool call for longer: it is gone too
const COMMAND_MAX = 30 * 60_000 // a command: of 40,126 real ones the slowest answer came after 28.8 minutes, waiting included
const COMMANDS = new Set(['Bash', 'PowerShell'])
const ODD = 15_000 // unreadable for this long: not half written, but a shape this file does not know
const WOKEN = 5000 // written this long after its finished mark: a message woke it again
const LOST = 30 * 60_000 // how long the manager is told of an agent that did not finish
const MANAGER = 'office-manager' // the manager as an agent (docs/office-manager.md): a CEO asked it something. It is in no count and has its seat already
const RECENT = 120_000 // how long an ended run stays among the runs: its report, the huddle after a set of jobs, its pay
const ROSTER_TTL = 10_000
const ROSTER_MAX = 400 // agent files, and skill folders
const BUDGET = 120 // ms one look may spend opening agent files: 279 of them took 3.4 s the first time
const ROSTER_DEPTH = 3
const KEEP_MESSAGES = 6
const PIECE = 1024 * 1024 // today's earlier part of a tab's record is read back in pieces of this size
const BACK = 40 // ms one look may spend on that
const BACK_MAX = 64 * PIECE // and never further back: of 127 records one held more than this of its last day

const list = dir => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}
const stat = file => {
  try {
    return fs.statSync(file)
  } catch {
    return undefined
  }
}
const short = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const keyOf = p => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))

function readPart(file, from, length) {
  const buf = Buffer.alloc(length)
  const fd = fs.openSync(file, 'r')
  try {
    return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, length, from))
  } finally {
    fs.closeSync(fd)
  }
}

/** The whole lines in a part of a file, and where the first of them begins: `from` itself when no line begins there. */
function linesOf(file, from, to) {
  const buf = Buffer.alloc(to - from)
  const fd = fs.openSync(file, 'r')
  let n
  try {
    n = fs.readSync(fd, buf, 0, buf.length, from)
  } finally {
    fs.closeSync(fd)
  }
  const cut = from ? buf.indexOf(10) + 1 : 0
  return { text: buf.toString('utf8', cut, n), at: from + cut, end: from + buf.lastIndexOf(10, n - 1) + 1 }
}

/** An agent definition's header: its name, what it is for, and whether it hands work to other agents. */
function parseAgentFile(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0].trim() !== '---') return undefined
  const fields = {}
  let field
  for (const line of lines.slice(1)) {
    if (line.trim() === '---') break
    const top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (top) {
      field = top[1]
      fields[field] = /^[>|][+-]?\d*$/.test(top[2].trim()) ? '' : top[2].trim()
    } else if (field && line.trim()) fields[field] = `${fields[field]} ${line.trim()}`.trim()
  }
  const plain = v => short((v ?? '').replace(/^(["'])([\s\S]*)\1$/, '$2'), 300)
  const name = plain(fields.name).slice(0, 80)
  if (!name) return undefined
  const lead = /(^|[\s,[(])(Agent|Task)\b/.test(fields.tools ?? '') || /(^|[-_])(ceo|orchestrator|team-lead)$/i.test(name)
  return { name, about: plain(fields.description), lead }
}

const textOf = content => (typeof content === 'string' ? content : Array.isArray(content) ? (content.find(b => b?.type === 'text')?.text ?? '') : '')

/** The end of a run's transcript: the tool it is inside, the last tool used, messages in and out, an interruption. */
function parseRunTail(text, cut = false) {
  const lines = text.split('\n')
  if (cut) lines.shift()
  const open = new Map()
  const messages = []
  let tool
  let interrupted = false
  let known = 0
  for (const line of lines) {
    if (!line.includes('"type":"assistant"') && !line.includes('"type":"user"')) continue
    let rec
    try {
      rec = JSON.parse(line)
    } catch {
      continue // cut at the start, or being written right now
    }
    const content = rec.message?.content
    const at = Date.parse(rec.timestamp) || 0
    if (content !== undefined) known++
    if (rec.type === 'assistant') {
      interrupted = false
      for (const b of Array.isArray(content) ? content : []) {
        if (b?.type !== 'tool_use') continue
        tool = short(b.name, 60)
        open.set(b.id, tool)
        if (b.name === 'SendMessage' && typeof b.input?.to === 'string') messages.push({ at, to: short(b.input.to, 80) })
      }
    } else if (rec.type === 'user') {
      const results = Array.isArray(content) ? content.filter(b => b?.type === 'tool_result') : []
      for (const b of results) open.delete(b.tool_use_id)
      if (results.length) continue
      const said = textOf(content)
      const mate = /^\s*<teammate-message[^>]*\bteammate_id="([^"]{1,80})"/.exec(said)
      if (said.startsWith('[Request interrupted')) interrupted = true
      else if (rec.origin?.kind === 'coordinator') messages.push({ at, from: 'main' })
      else if (mate) messages.push({ at, from: mate[1] })
    }
  }
  return { open: [...open.values()].pop(), tool, messages: messages.slice(-KEEP_MESSAGES), interrupted, known }
}

/**
 * What part of a tab's transcript says, added to what is known: the skill it loaded last, which agents it started, how each ended last, and
 * when each finished a job. Claude Code queues one notice for each end, at that moment; of 872 ends each was one finished job.
 * A tab that was at work is handed the notice later, some as a message of its own: that copy counts only where none was queued.
 */
function parseTab(text, told) {
  const { ended, started, jobs } = told
  const end = (id, v) => ended.get(id)?.at > v.at || ended.set(id, v)
  for (const line of text.split('\n')) {
    if (!line.includes('<task-notification>') && !line.includes('"TaskStop"') && !line.includes('"agentId"') && !line.includes('"name":"Skill"')) continue
    let rec
    try {
      rec = JSON.parse(line)
    } catch {
      continue
    }
    const content = rec.message?.content
    const at = Date.parse(rec.timestamp) || 0
    if (rec.type === 'assistant') {
      for (const b of Array.isArray(content) ? content : []) {
        if (b?.name === 'TaskStop' && typeof b.input?.task_id === 'string') end(b.input.task_id, { at, ok: false, halted: true })
        // Its name alone: what it was asked to do stays in the record.
        if (b?.type === 'tool_use' && b.name === 'Skill' && typeof b.input?.skill === 'string' && !(told.skill?.at > at)) told.skill = { name: short(b.input.skill, 80), at }
      }
      continue
    }
    const queued = rec.type === 'queue-operation' && rec.operation === 'enqueue'
    if (!queued && rec.type !== 'user') continue
    if (typeof rec.toolUseResult?.agentId === 'string') started.set(rec.toolUseResult.agentId, at)
    const note = textOf(queued ? rec.content : content)
    const id = /<task-notification>[\s\S]*?<task-id>([\w-]{1,80})<\/task-id>/.exec(note)?.[1]
    const status = /<status>(\w{1,30})<\/status>/.exec(note)?.[1]
    const before = ended.get(id)
    if (!id || !status || status === 'running' || (before?.queued && !queued)) continue
    const ok = status === 'completed'
    // Stopped by its tab, whatever is recorded after that: nobody has to be told.
    end(id, { at, ok, halted: !ok && (before?.halted || status !== 'failed'), queued })
    if (ok && queued) jobs.set(id, (jobs.get(id) ?? new Set()).add(at))
  }
}

/** When the last record in some lines was written. */
function lastTime(text) {
  for (const line of text.split('\n').reverse()) {
    try {
      const at = Date.parse(JSON.parse(line).timestamp)
      if (at) return at
    } catch {
      // empty, or cut
    }
  }
  return undefined
}

/** 'working', 'done' or 'stopped'. The measurements behind the numbers are in docs/office-tab-design.md. */
function runState({ finished, wroteAt, markedAt, open, interrupted, ownerStart, ended }, now) {
  if (ended && wroteAt <= ended.at + WOKEN) return ended.ok ? 'done' : 'stopped'
  if (finished && wroteAt <= markedAt + WOKEN) return 'done'
  if (interrupted || wroteAt < ownerStart) return 'stopped'
  const silent = now - wroteAt
  return silent < QUIET || (open !== undefined && silent < (COMMANDS.has(open) ? COMMAND_MAX : TOOL_MAX)) ? 'working' : 'stopped'
}

/** The main folder of the repository a folder is in (a worktree's is where it was made from); itself when in none. */
function repoOf(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    const git = path.join(d, '.git')
    const st = stat(git)
    if (st?.isDirectory()) return d
    if (st?.isFile()) {
      let target = ''
      try {
        target = /^gitdir:\s*(.+?)\s*$/m.exec(readPart(git, 0, 4096))?.[1] ?? ''
      } catch {}
      const main = /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(target)?.[1]
      return main ? path.resolve(d, main) : d
    }
    if (path.dirname(d) === d) return path.resolve(dir)
  }
}

class OfficeReader {
  constructor({ home = CLAUDE, alive = pidAlive, now = Date.now, tick = () => performance.now(), budget = BUDGET } = {}) {
    Object.assign(this, { home, alive, now, tick, budget })
    this.repos = new Map() // folder -> its repository's main folder
    this.rosters = new Map() // repository -> { at, agents }
    this.shelves = new Map() // repository -> { at, own }: the skills it has
    this.files = new Map() // agent definition -> { stamp, agent }
    this.metas = new Map() // .meta.json -> { stamp, meta }
    this.tails = new Map() // run transcript -> { size, info }
    this.starts = new Map() // run transcript -> when it began
    this.transcripts = new Map() // session -> its transcript
    this.roles = new Map() // transcript -> the agent the tab was started as
    this.told = new Map() // transcript -> { size, end, gaps, ended, started, jobs, skill }: what the tab recorded
    this.shown = [] // the transcripts of the tabs in the last snapshot
    this.odd = new Map() // a file that cannot be read -> since when
    this.where = new Map() // run -> its transcript
  }

  repo(dir) {
    const k = keyOf(dir)
    if (!this.repos.has(k)) this.repos.set(k, repoOf(dir))
    return this.repos.get(k)
  }

  /** The key under which `everyone` and `snapshot` list the repository a folder is in. */
  key(dir) {
    return keyOf(this.repo(dir))
  }

  roster(root) {
    const hit = this.rosters.get(root)
    if (hit && this.now() - hit.at < ROSTER_TTL) return hit.agents
    const agents = new Map()
    let seen = 0
    let whole = true // false: out of time, the next look goes on from here
    const from = this.tick()
    const walk = (dir, depth) => {
      for (const f of list(dir)) {
        const p = path.join(dir, f.name)
        if (f.isDirectory() && depth < ROSTER_DEPTH) walk(p, depth + 1)
        if (!f.isFile() || !f.name.endsWith('.md') || ++seen > ROSTER_MAX) continue
        const st = stat(p)
        if (!st) continue
        const stamp = `${st.size}:${st.mtimeMs}`
        let e = this.files.get(p)
        if (e?.stamp !== stamp) {
          whole = whole && this.tick() - from <= this.budget
          if (!whole) continue
          try {
            e = { stamp, agent: parseAgentFile(readPart(p, 0, Math.min(st.size, HEAD))) }
          } catch {
            continue
          }
          this.files.set(p, e)
        }
        if (e.agent && !agents.has(e.agent.name)) agents.set(e.agent.name, e.agent)
      }
    }
    walk(path.join(root, '.claude', 'agents'), 0)
    const out = [...agents.values()].sort((a, b) => b.lead - a.lead || a.name.localeCompare(b.name))
    this.rosters.set(root, { at: whole ? this.now() : -Infinity, agents: out })
    return out
  }

  /** How many skills a repository has of its own, and which of them changed last. A linked folder counts like any other. */
  skills(root) {
    const hit = this.shelves.get(root)
    if (hit && this.now() - hit.at < ROSTER_TTL) return hit.own
    const dir = path.join(root, '.claude', 'skills')
    const own = { count: 0, changed: undefined }
    for (const { name } of list(dir).slice(0, ROSTER_MAX)) {
      const at = stat(path.join(dir, name, 'SKILL.md'))?.mtimeMs
      if (at === undefined) continue
      own.count++
      if (!(own.changed?.at >= at)) own.changed = { name: short(name, 80), at }
    }
    this.shelves.set(root, { at: this.now(), own })
    return own
  }

  /** A tab's transcript sits under the folder it was started in, which is not always the one it works in now. */
  transcript(s) {
    const hit = this.transcripts.get(s.id)
    if (hit) return hit
    const usual = transcriptFor(this.home, s.cwd, s.id)
    let file = stat(usual) ? usual : undefined
    if (!file) {
      const projects = path.join(this.home, 'projects')
      file = list(projects).map(d => path.join(projects, d.name, `${s.id}.jsonl`)).find(stat)
    }
    if (file) this.transcripts.set(s.id, file)
    return file ?? usual
  }

  role(file) {
    if (this.roles.has(file)) return this.roles.get(file)
    const size = stat(file)?.size ?? 0
    if (!size) return undefined
    let role
    try {
      const found = [...readPart(file, 0, Math.min(size, ROLE_HEAD)).matchAll(/^\{"type":"agent-setting","agentSetting":"([^"\\]{1,80})"/gm)]
      role = found.pop()?.[1]
    } catch {}
    if (role || size >= ROLE_HEAD) this.roles.set(file, role)
    return role
  }

  meta(file, st) {
    const stamp = `${st.size}:${st.mtimeMs}`
    const hit = this.metas.get(file)
    if (hit?.stamp === stamp) return hit.meta
    let raw
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {}
    if (!raw || typeof raw !== 'object') return undefined
    const meta = { type: short(raw.agentType, 80) || 'agent', label: short(raw.description, 120), name: short(raw.name, 80), finished: raw.finished === true }
    this.metas.set(file, { stamp, meta })
    return meta
  }

  tail(file, size) {
    const hit = this.tails.get(file)
    if (hit?.size === size) return hit.info
    const n = Math.min(size, TAIL)
    const info = parseRunTail(readPart(file, size - n, n), size > n)
    this.tails.set(file, { size, info })
    return info
  }

  /**
   * What the tab says about its agents. Added up over time: the end of the file moves on, an ended agent stays ended.
   * What lies before that end and was not read at an earlier look is left as a gap for catchUp().
   */
  tells(file) {
    const size = stat(file)?.size ?? 0
    const e = this.told.get(file) ?? { size: 0, end: 0, gaps: [], ended: new Map(), started: new Map(), jobs: new Map() }
    if (size && size !== e.size) {
      try {
        const part = linesOf(file, Math.max(0, size - ROLE_HEAD), size)
        parseTab(part.text, e)
        const from = Math.max(size < e.size ? 0 : e.end - 1, part.at - BACK_MAX, 0) // from the line break before: the line after it is whole
        if (from < part.at - 1) e.gaps.push({ from, to: part.at })
        Object.assign(e, { size, end: part.end })
      } catch {}
      this.told.set(file, e)
    }
    return e
  }

  /**
   * Reads today's earlier part of the shown tabs' records, for the folders of the jobs finished today: for a short while a look,
   * the newest first, until a piece ends before midnight. True while there is more to read now. To be called once the picture is out.
   */
  catchUp() {
    const from = this.tick()
    const midnight = new Date(this.now()).setHours(0, 0, 0, 0)
    for (const file of this.shown) {
      const e = this.told.get(file)
      while (e?.gaps.length) {
        if (this.tick() - from > BACK) return true
        const gap = e.gaps.at(-1)
        const start = Math.max(gap.from, gap.to - PIECE)
        try {
          const { text, at } = linesOf(file, start, gap.to)
          parseTab(text, e)
          gap.to = at < gap.to ? at : start // a line longer than a piece holds no notice: passed over
          if (lastTime(text) < midnight) e.gaps = []
          else if (start === gap.from) e.gaps.pop()
        } catch {
          break // locked: a later look tries again
        }
      }
    }
    return false
  }

  startOf(file, st) {
    if (!this.starts.has(file)) {
      const at = Date.parse(/"timestamp":"(\d{4}-[^"]{10,30})"/.exec(readPart(file, 0, Math.min(st.size, HEAD)))?.[1])
      this.starts.set(file, at || st.birthtimeMs)
    }
    return this.starts.get(file)
  }

  /** The runs of one tab: at work or just ended, the newest ended job of each kind of agent, and how many jobs each kind finished since midnight. */
  runs(tab, dir, out, old, lastJobs, told, odd, doneToday = Object.create(null)) {
    const now = this.now()
    const midnight = new Date(now).setHours(0, 0, 0, 0)
    const files = new Set()
    const scan = folder => {
      for (const f of list(folder)) {
        if (!f.isFile() || !/^agent-[\w-]+\.jsonl$/.test(f.name)) continue
        const file = path.join(folder, f.name)
        const id = f.name.slice('agent-'.length, -'.jsonl'.length)
        const metaFile = path.join(folder, `agent-${id}.meta.json`)
        const [st, mt] = [stat(file), stat(metaFile)]
        const meta = mt && this.meta(metaFile, mt)
        files.add(id)
        this.where.set(id, file)
        if (st?.size && !meta && now - st.mtimeMs < QUIET) odd.add(file)
        if (!st?.size || !meta || meta.type === MANAGER) continue
        const base = { finished: meta.finished, wroteAt: st.mtimeMs, markedAt: mt.mtimeMs, ownerStart: tab.startedAt, ended: told.ended.get(id) }
        try {
          // Only a run that could be at work is opened.
          const maybe = runState({ ...base, open: '' }, now) === 'working'
          const info = maybe ? this.tail(file, st.size) : { messages: [] }
          // A cut tail can be one long tool result: nothing to read there, yet nothing wrong.
          if (maybe && !info.known && st.size <= TAIL) odd.add(file)
          const state = maybe ? runState({ ...base, open: info.open, interrupted: info.interrupted }, now) : runState(base, now)
          // Each end its tab recorded is a finished job; finished without one, it is one job.
          const jobs = [...(told.jobs.get(id) ?? [])].filter(at => at >= midnight).length || (state === 'done' && st.mtimeMs >= midnight ? 1 : 0)
          if (jobs) doneToday[meta.type] = (doneToday[meta.type] ?? 0) + jobs
          // It failed or vanished; nobody stopped it, and its tab was not closed.
          const lost = state === 'stopped' && (base.ended ? !base.ended.ok && !base.ended.halted : !info.interrupted && st.mtimeMs >= tab.startedAt) ? { lost: true } : {}
          if (state !== 'working') {
            if (!(lastJobs[meta.type]?.at > st.mtimeMs)) lastJobs[meta.type] = { label: meta.label, at: st.mtimeMs }
            if (now - st.mtimeMs > RECENT) {
              old.push({ file, st, run: { id, type: meta.type, label: meta.label, tab: tab.id, state, ...lost } })
              continue
            }
          }
          const run = { id, type: meta.type, name: meta.name, label: meta.label, tab: tab.id, state, startedAt: this.startOf(file, st), wroteAt: st.mtimeMs, tool: info.tool, inside: state === 'working' ? info.open : undefined, messages: info.messages, ...lost }
          if (state !== 'working') run.endedAt = st.mtimeMs
          out.push(run)
        } catch {
          // gone or locked between the listing and the read: the next look has it
        }
      }
    }
    scan(dir)
    for (const d of list(path.join(dir, 'workflows'))) if (d.isDirectory()) scan(path.join(dir, 'workflows', d.name))
    for (const [id, at] of told.started) if (!files.has(id) && now - at < QUIET) odd.add(`${dir}:${id}`)
  }

  /**
   * What a job was and what came of it: the text it was given and its last report. For the huddle (huddle.js) alone;
   * no snapshot holds it.
   */
  story(id) {
    const file = this.where.get(id)
    const size = file && stat(file)?.size
    if (!size) return undefined
    try {
      const lines = (from, length) => readPart(file, from, length).split('\n').flatMap(l => {
        if (!l.includes('"type":"user"') && !l.includes('"type":"assistant"')) return []
        try {
          return [JSON.parse(l)]
        } catch {
          return [] // cut
        }
      })
      const asked = textOf(lines(0, Math.min(size, HEAD)).find(r => r.type === 'user')?.message?.content)
      const blocks = lines(Math.max(0, size - TAIL), Math.min(size, TAIL)).filter(r => r.type === 'assistant' && Array.isArray(r.message?.content)).flatMap(r => r.message.content)
      const handed = blocks.filter(b => b?.type === 'tool_use' && b.name === 'SubagentHandback' && typeof b.input?.message === 'string').pop()?.input.message
      return { asked, said: handed ?? blocks.filter(b => b?.type === 'text' && b.text?.length > 60).pop()?.text ?? '' }
    } catch {
      return undefined
    }
  }

  /** When the ended ones began, the newest first. Each is opened once; what the budget leaves out, the next look has. */
  past(old) {
    const from = this.tick()
    const out = []
    for (const { file, st, run } of old.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs)) {
      if (!this.starts.has(file) && this.tick() - from > this.budget) break
      try {
        out.push({ ...run, startedAt: this.startOf(file, st), endedAt: st.mtimeMs })
      } catch {
        // gone since the listing
      }
    }
    return out
  }

  /**
   * Every repository with an open tab, for the manager (manager.js): its tabs, its agents at work, and those that ended without
   * finishing a short while ago. What `snapshot` counts as unreadable is not touched.
   */
  everyone() {
    const offices = new Map()
    for (const s of readSessions(this.home, this.alive)) {
      const root = this.repo(s.cwd)
      const key = keyOf(root)
      if (!offices.has(key)) offices.set(key, { key, label: path.basename(root) || root, tabs: [], runs: [] })
      const { tabs, runs } = offices.get(key)
      const file = this.transcript(s)
      const [now, old] = [[], []]
      this.runs(s, path.join(file.slice(0, -'.jsonl'.length), 'subagents'), now, old, {}, this.tells(file), new Set())
      tabs.push({ id: s.id, title: tabFacts(file).title ?? s.name, status: s.status, waitingFor: s.waitingFor })
      const ended = old.filter(o => o.run.lost && this.now() - o.st.mtimeMs <= LOST).map(o => ({ ...o.run, wroteAt: o.st.mtimeMs }))
      runs.push(...now.filter(r => r.state === 'working' || r.lost), ...ended)
    }
    for (const o of offices.values()) o.runs.sort((a, b) => (a.id < b.id ? -1 : 1))
    return [...offices.values()].sort((a, b) => a.label.localeCompare(b.label))
  }

  /**
   * One repository's office. `folders` are the window's own; `pick` is a repository key from an earlier
   * snapshot, used only while it is still on the list.
   */
  snapshot({ folders = [], pick } = {}) {
    const sessions = readSessions(this.home, this.alive)
    const repos = new Map()
    const add = (root, own) => {
      const key = keyOf(root)
      if (!repos.has(key)) repos.set(key, { key, root, label: path.basename(root) || root, own, tabs: 0 })
      return repos.get(key)
    }
    for (const f of folders) add(this.repo(f), true)
    const placed = sessions.map(s => ({ s, repo: add(this.repo(s.cwd), false) }))
    for (const p of placed) p.repo.tabs++
    const all = [...repos.values()].sort((a, b) => b.own - a.own || a.label.localeCompare(b.label))
    const repo = repos.get(pick) ?? all.find(r => r.own && (r.tabs || this.roster(r.root).length)) ?? [...all].sort((a, b) => b.tabs - a.tabs)[0]
    const tabs = []
    const runs = []
    const old = []
    const lastJobs = Object.create(null)
    const doneToday = Object.create(null) // kind of agent -> jobs finished since midnight, in the open tabs of this repository
    const odd = new Set()
    const midnight = new Date(this.now()).setHours(0, 0, 0, 0)
    let loaded // the skill an open tab loaded last today: what lies further back is not read, so nothing is said of it
    this.shown = []
    for (const { s } of placed.filter(p => p.repo === repo)) {
      const file = this.transcript(s)
      this.shown.push(file)
      const tab = { id: s.id, title: tabFacts(file).title ?? s.name, role: this.role(file), status: s.status, waitingFor: s.waitingFor, startedAt: s.startedAt }
      tabs.push(tab)
      const told = this.tells(file)
      if (told.skill?.at >= midnight && !(loaded?.at >= told.skill.at)) loaded = told.skill
      this.runs(tab, path.join(file.slice(0, -'.jsonl'.length), 'subagents'), runs, old, lastJobs, told, odd, doneToday)
    }
    for (const k of this.odd.keys()) if (!odd.has(k)) this.odd.delete(k)
    for (const k of odd) if (!this.odd.has(k)) this.odd.set(k, this.now())
    return {
      repo: repo && { key: repo.key, label: repo.label },
      repos: all.map(({ key, label, tabs: n }) => ({ key, label, tabs: n })),
      roster: repo ? this.roster(repo.root) : [],
      tabs,
      runs: runs.sort((a, b) => (a.id < b.id ? -1 : 1)),
      past: this.past(old),
      lastJobs,
      doneToday,
      skills: repo && { ...this.skills(repo.root), loaded },
      unreadable: [...this.odd.values()].filter(since => this.now() - since >= ODD).length,
      now: this.now(),
    }
  }
}

module.exports = { OfficeReader, parseAgentFile, parseRunTail, repoOf, runState }
