// Disk side of the Plan Progress tab: finds a workspace's Claude Code sessions,
// reads a transcript and its sub-agent and workflow files incrementally, and
// works out which plugin ships each skill, agent, hook and MCP server. Read-only:
// nothing here writes, and nothing leaves the machine.
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { slim, mcpKey } = require('./model.js')

const CLAUDE = path.join(os.homedir(), '.claude')
const PROJECTS = path.join(CLAUDE, 'projects')
const LOOKUP_TTL = 60_000
const PLAN_MAX = 1 << 20
const CACHE_IDLE = 10 * 60_000

const readJson = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}
const exists = p => {
  try {
    fs.accessSync(p)
    return true
  } catch {
    return false
  }
}
const list = dir => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

// Claude Code names a project's folder after its path with every non-alphanumeric as '-'.
const slug = dir => dir.replace(/[^A-Za-z0-9]/g, '-')

function projectDirFor(folder) {
  if (!folder) return undefined
  const want = slug(folder).toLowerCase()
  const hit = list(PROJECTS).find(d => d.isDirectory() && d.name.toLowerCase() === want)
  return hit ? path.join(PROJECTS, hit.name) : undefined
}

function newestProjectDir() {
  let best
  for (const d of list(PROJECTS)) {
    if (!d.isDirectory()) continue
    for (const f of list(path.join(PROJECTS, d.name))) {
      if (!f.name.endsWith('.jsonl')) continue
      const p = path.join(PROJECTS, d.name, f.name)
      const m = fs.statSync(p).mtimeMs
      if (!best || m > best.m) best = { dir: path.join(PROJECTS, d.name), m }
    }
  }
  return best?.dir
}

const tails = new Map() // file -> { size, info }: the list is rebuilt every tick

// The last 64 KB holds the ai-title / last-prompt records, the working folder
// and the last turn, so a list of sessions never reads whole transcripts, and a
// file that did not grow is not read at all.
function tailInfo(file, size) {
  const hit = tails.get(file)
  if (hit?.size === size) return hit.info
  let info
  try {
    info = readTail(file, size)
  } catch {
    info = {}
  }
  tails.set(file, { size, info })
  return info
}

const tailTitle = (file, size) => tailInfo(file, size).title

const unescape = raw => {
  try {
    return JSON.parse(`"${raw}"`)
  } catch {
    return raw
  }
}

function readTail(file, size) {
  const n = Math.min(size, 64 * 1024)
  const buf = Buffer.alloc(n)
  const fd = fs.openSync(file, 'r')
  try {
    fs.readSync(fd, buf, 0, n, size - n)
  } finally {
    fs.closeSync(fd)
  }
  let title
  let prompt
  let cwd
  let state
  for (const line of buf.toString('utf8').split('\n')) {
    if (line.includes('"type":"ai-title"')) title = /"aiTitle":"((?:[^"\\]|\\.)*)"/.exec(line)?.[1] ?? title
    if (line.includes('"type":"last-prompt"')) prompt = /"lastPrompt":"((?:[^"\\]|\\.)*)"/.exec(line)?.[1] ?? prompt
    cwd = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(line)?.[1] ?? cwd
    // The turn is over when the last reply ended it; a prompt or a tool result after that means work.
    if (line.includes('"type":"assistant"')) state = line.includes('"stop_reason":"end_turn"') ? 'idle' : 'working'
    else if (line.includes('"type":"user"') && !line.includes('"isMeta":true')) state = 'working'
  }
  const raw = title ?? prompt
  return { title: raw ? unescape(raw).slice(0, 90) : undefined, cwd: cwd ? unescape(cwd) : undefined, state }
}

const LIVE_WINDOW = 15 * 60_000

/** Every session, in any project, whose transcript moved in the last 15 minutes. */
function liveSessions(within = LIVE_WINDOW, root = PROJECTS) {
  const now = Date.now()
  const out = []
  for (const d of list(root)) {
    if (!d.isDirectory()) continue
    const dir = path.join(root, d.name)
    for (const f of list(dir)) {
      if (!f.isFile() || !f.name.endsWith('.jsonl')) continue
      const file = path.join(dir, f.name)
      let st
      try {
        st = fs.statSync(file)
      } catch {
        continue
      }
      if (now - st.mtimeMs > within) continue
      const info = tailInfo(file, st.size)
      out.push({
        id: f.name.slice(0, -'.jsonl'.length),
        file,
        project: info.cwd ? path.basename(info.cwd) : d.name,
        title: info.title ?? f.name.slice(0, 8),
        state: info.state ?? 'working',
        mtime: st.mtimeMs,
      })
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime)
}

function listSessions(projectDir, limit = 15) {
  if (!projectDir) return []
  return list(projectDir)
    .filter(f => f.isFile() && f.name.endsWith('.jsonl'))
    .map(f => {
      const file = path.join(projectDir, f.name)
      const st = fs.statSync(file)
      return { id: f.name.slice(0, -6), file, mtime: st.mtimeMs, size: st.size }
    })
    .sort((a, b) => b.mtime - a.mtime)
    .slice(0, limit)
    .map(s => ({ ...s, title: tailTitle(s.file, s.size) }))
}

// Reads only what was appended since the last call; a file that shrank was
// rewritten and is read again from the start.
class JsonlCache {
  constructor() {
    this.files = new Map()
  }

  read(file) {
    let st
    try {
      st = fs.statSync(file)
    } catch {
      this.files.delete(file)
      return undefined
    }
    let e = this.files.get(file)
    if (!e || st.size < e.offset) e = { offset: 0, records: [], rest: Buffer.alloc(0), mtime: 0 }
    if (st.size > e.offset) {
      const len = st.size - e.offset
      const buf = Buffer.alloc(len)
      const fd = fs.openSync(file, 'r')
      try {
        fs.readSync(fd, buf, 0, len, e.offset)
      } finally {
        fs.closeSync(fd)
      }
      e.offset = st.size
      // Split on the newline byte so a multi-byte character cut at the end waits for the rest.
      const data = Buffer.concat([e.rest, buf])
      const end = data.lastIndexOf(0x0a)
      e.rest = end < 0 ? data : data.subarray(end + 1)
      if (end >= 0) {
        for (const line of data.subarray(0, end).toString('utf8').split('\n')) {
          if (!line.trim()) continue
          try {
            const r = slim(JSON.parse(line))
            if (r) e.records.push(r)
          } catch {
            // a line being written right now; the next read has it whole
          }
        }
      }
    }
    e.mtime = st.mtimeMs
    e.used = Date.now()
    this.files.set(file, e)
    return e
  }

  // Drops files no view has read for a while: the tab and the status-bar item
  // may follow different sessions without each re-reading the other's from scratch.
  forget(keep, idle = CACHE_IDLE) {
    const now = Date.now()
    for (const [f, e] of this.files) if (!keep.has(f) && now - (e.used ?? 0) > idle) this.files.delete(f)
  }
}

function subagentFiles(sessionDir) {
  const out = []
  const scan = (dir, workflowRun) => {
    for (const f of list(dir)) {
      if (f.isFile() && /^agent-.+\.jsonl$/.test(f.name)) {
        const id = f.name.slice('agent-'.length, -'.jsonl'.length)
        out.push({ id, file: path.join(dir, f.name), metaFile: path.join(dir, `agent-${id}.meta.json`), workflowRun })
      }
    }
  }
  const sub = path.join(sessionDir, 'subagents')
  scan(sub)
  for (const d of list(path.join(sub, 'workflows'))) if (d.isDirectory()) scan(path.join(sub, 'workflows', d.name), d.name)
  return out
}

// A sub-agent's own transcript, found by its id under the session's folder (workflow runs included).
function findAgentFile(sessionFile, agentId) {
  if (typeof agentId !== 'string' || !/^[\w-]+$/.test(agentId) || !sessionFile?.endsWith('.jsonl')) return undefined
  return subagentFiles(sessionFile.slice(0, -'.jsonl'.length)).find(s => s.id === agentId)?.file
}

const DETAIL_MAX = 20_000
const clip = s => (s.length > DETAIL_MAX ? `${s.slice(0, DETAIL_MAX)}\n… (${(s.length - DETAIL_MAX).toLocaleString()} more characters in the transcript)` : s)
const textBlocks = content => (typeof content === 'string' ? content : Array.isArray(content) ? content.filter(b => b?.type === 'text').map(b => b.text ?? '').join('\n') : '')

// What an agent was asked and what it answered: its first prompt and its last
// message's text, read from its transcript when someone opens its row.
function readAgentDetail(sessionFile, agentId) {
  const file = findAgentFile(sessionFile, agentId)
  if (!file) return undefined
  let prompt = ''
  let report = ''
  let lastId
  let handedBack
  let records = 0
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    let r
    try {
      r = JSON.parse(line)
    } catch {
      continue
    }
    records += 1
    if (!prompt && r.type === 'user') prompt = textBlocks(r.message?.content)
    if (r.type !== 'assistant') continue
    // An agent that hands back says its report in the handback's message: that is the report.
    const handback = (r.message?.content ?? []).find(b => b?.type === 'tool_use' && b.name === 'SubagentHandback')?.input?.message
    if (typeof handback === 'string' && handback.trim()) {
      handedBack = handback
      continue
    }
    const text = textBlocks(r.message?.content)
    if (!text.trim()) continue
    // A message streams one block per record: the last message's blocks make the report.
    const id = r.message?.id
    report = id !== undefined && id === lastId ? `${report}\n${text}` : text
    lastId = id
  }
  return { id: agentId, file, records, prompt: clip(prompt.trim()), report: clip((handedBack ?? report).trim()), handedBack: handedBack !== undefined }
}

function workflowStates(sessionDir) {
  const dir = path.join(sessionDir, 'workflows')
  return list(dir)
    .filter(f => f.isFile() && /^wf_.+\.json$/.test(f.name))
    .map(f => ({ runId: f.name.slice(0, -5), json: readJson(path.join(dir, f.name)) }))
    .filter(w => w.json)
}

function readPlan(file) {
  try {
    const st = fs.statSync(file)
    if (st.size > PLAN_MAX) return undefined
    return fs.readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

const planFiles = new Map() // path -> { mtime, text }: a plan is read again only when it moved

function planFile(file) {
  let mtime
  try {
    mtime = fs.statSync(file).mtimeMs
  } catch {
    planFiles.delete(file)
    return undefined
  }
  const hit = planFiles.get(file)
  if (hit?.mtime === mtime) return { path: file, ...hit }
  const entry = { mtime, text: readPlan(file) }
  planFiles.set(file, entry)
  return { path: file, ...entry }
}

const markdownIn = dir =>
  list(dir)
    .filter(f => f.isFile() && /\.md$/i.test(f.name))
    .map(f => path.join(dir, f.name))

// Superpowers plans live in the project, whichever session wrote them.
function superpowersPlans(cwd) {
  if (!cwd) return []
  return markdownIn(path.join(cwd, 'docs', 'superpowers', 'plans')).map(planFile).filter(Boolean)
}

// Plan mode writes to ~/.claude/plans/ whatever the project; the newest is the candidate.
function newestPlanModeFile(dir = path.join(CLAUDE, 'plans')) {
  let best
  for (const file of markdownIn(dir)) {
    let m
    try {
      m = fs.statSync(file).mtimeMs
    } catch {
      continue
    }
    if (!best || m > best.m) best = { file, m }
  }
  return best ? planFile(best.file) : undefined
}

// The usage-meter mod's plan-limit readings (5h / 7d percent), one line per
// turn from every session. Read again only when the file changed.
const HISTORY = path.join(CLAUDE, 'usage-meter', 'history.jsonl')
let history = { stamp: undefined, readings: [] }

function readHistory(file = HISTORY) {
  let st
  try {
    st = fs.statSync(file)
  } catch {
    return []
  }
  const stamp = `${st.size}:${st.mtimeMs}`
  if (history.stamp === stamp && history.file === file) return history.readings
  const readings = []
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      readings.push(JSON.parse(line))
    } catch {
      // a line cut by a concurrent write; the next one is whole
    }
  }
  history = { file, stamp, readings }
  return readings
}

// The plugin router's profiles (what each switches on) and the plugins pinned in
// all of them, read from router.ps1 itself so a suggestion names a real profile.
// Read-only: the tab only ever copies a /route command for the person to paste.
const ROUTER = path.join(CLAUDE, 'router', 'router.ps1')
let router = { stamp: undefined, value: undefined }

function parseRouter(text) {
  const names = block => [...block.replace(/#.*$/gm, '').matchAll(/'([^'@\s]+)@[^'\s]+'/g)].map(m => m[1])
  const start = text.indexOf('$PROFILES')
  if (start < 0) return undefined
  const body = text.slice(start, text.indexOf('\n}', start))
  const profiles = []
  for (const m of body.matchAll(/^\s*'([a-z0-9-]+)'\s*=\s*@\{([\s\S]*?)^\s*\}/gm)) {
    const listed = /Plugins\s*=\s*@\(([\s\S]*?)\)/.exec(m[2])?.[1]
    // 'full' is computed from the cost table rather than listed: nothing can be left out of it.
    if (listed === undefined || (!listed.includes("'") && listed.includes('$'))) continue
    profiles.push({ name: m[1], plugins: names(listed) })
  }
  const pinned = /\$PINNED\s*=\s*@\(([\s\S]*?)\n\)/.exec(text)?.[1] ?? ''
  return { pinned: names(pinned), profiles }
}

function readRouter(file = ROUTER) {
  let st
  try {
    st = fs.statSync(file)
  } catch {
    return undefined
  }
  const stamp = `${st.size}:${st.mtimeMs}`
  if (router.stamp === stamp && router.file === file) return router.value
  let value
  try {
    value = parseRouter(fs.readFileSync(file, 'utf8'))
  } catch {
    value = undefined
  }
  router = { file, stamp, value }
  return value
}

// ---- who ships what ------------------------------------------------------

// A hook record names its hook by statusMessage when it has one ("Routing
// plugins"), else by command, so both identify the owner.
function hookCommands(node, out = []) {
  if (Array.isArray(node)) for (const x of node) hookCommands(x, out)
  else if (node && typeof node === 'object') {
    if (typeof node.command === 'string') out.push(node.command)
    if (typeof node.statusMessage === 'string') out.push(node.statusMessage)
    for (const v of Object.values(node)) if (v && typeof v === 'object') hookCommands(v, out)
  }
  return out
}

function findFile(dir, base, depth = 3) {
  if (depth < 0) return false
  for (const f of list(dir)) {
    if (f.isFile() && f.name === base) return true
    if (f.isDirectory() && findFile(path.join(dir, f.name), base, depth - 1)) return true
  }
  return false
}

// `claude` is the ~/.claude folder; the tests pass a temporary one.
function buildLookup(cwd, claude = CLAUDE) {
  const settingsFiles = [path.join(claude, 'settings.json')]
  if (cwd) settingsFiles.push(path.join(cwd, '.claude', 'settings.json'), path.join(cwd, '.claude', 'settings.local.json'))
  const settings = settingsFiles.map(readJson).filter(Boolean)
  const enabled = Object.assign({}, ...settings.map(s => s.enabledPlugins ?? {}))
  const installed = readJson(path.join(claude, 'plugins', 'installed_plugins.json'))?.plugins ?? {}

  const plugins = new Map() // name -> { key, installPath, enabled }
  for (const [key, entries] of Object.entries(installed)) {
    const name = key.split('@')[0]
    plugins.set(name, { key, installPath: entries?.[0]?.installPath, enabled: enabled[key] === true })
  }
  // Mods and --plugin-dir style folders named in settings env.
  for (const s of settings) {
    for (const dir of String(s.env?.CLAUDE_CODE_PLUGIN_DIRS ?? '').split(path.delimiter).filter(Boolean)) {
      const name = readJson(path.join(dir, '.claude-plugin', 'plugin.json'))?.name
      if (name) plugins.set(name, { key: name, installPath: dir, enabled: true })
    }
  }

  const byCommand = new Map()
  for (const [name, p] of plugins) {
    if (!p.enabled || !p.installPath) continue
    const manifest = readJson(path.join(p.installPath, '.claude-plugin', 'plugin.json'))
    const files = [path.join(p.installPath, 'hooks', 'hooks.json')]
    if (typeof manifest?.hooks === 'string') files.push(path.join(p.installPath, manifest.hooks))
    const cmds = [...files.map(readJson).flatMap(j => hookCommands(j ?? {})), ...(manifest && typeof manifest.hooks === 'object' ? hookCommands(manifest.hooks) : [])]
    for (const c of cmds) byCommand.set(c, [...new Set([...(byCommand.get(c) ?? []), name])])
  }
  const settingsCommands = new Set(settings.flatMap(s => hookCommands(s.hooks ?? {})))

  const plugin = name => ({ key: `plugin:${name}`, label: name, kind: 'plugin' })
  const project = { key: 'project', label: 'This project (.claude/)', kind: 'project' }
  const user = { key: 'user', label: 'Your skills (~/.claude/)', kind: 'user' }
  const builtin = { key: 'builtin', label: 'Built-in', kind: 'builtin' }
  const projectDir = cwd ? path.join(cwd, '.claude') : undefined

  return {
    plugins: [...plugins.entries()].filter(([, p]) => p.enabled).map(([name]) => name),
    skill(name) {
      const i = name.indexOf(':')
      if (i > 0) {
        const prefix = name.slice(0, i)
        const rest = name.slice(i + 1)
        if (projectDir && exists(path.join(projectDir, 'commands', prefix, `${rest}.md`))) return project
        if (exists(path.join(claude, 'commands', prefix, `${rest}.md`))) return user
        if (plugins.has(prefix)) return plugin(prefix)
        // Not installed here: the claude.ai account's own skills (anthropic-skills:*).
        return { key: `account:${prefix}`, label: prefix === 'anthropic-skills' ? 'Claude.ai account skills' : prefix, kind: 'account' }
      }
      if (projectDir && ['skills', 'commands', 'workflows'].some(d => exists(path.join(projectDir, d, d === 'skills' ? name : `${name}.${d === 'workflows' ? 'js' : 'md'}`)))) return project
      if (exists(path.join(claude, 'skills', name)) || exists(path.join(claude, 'commands', `${name}.md`))) return user
      return builtin
    },
    agent(type) {
      const i = type.indexOf(':')
      if (i > 0) return plugin(type.slice(0, i))
      if (projectDir && findFile(path.join(projectDir, 'agents'), `${type}.md`)) return project
      if (findFile(path.join(claude, 'agents'), `${type}.md`)) return user
      return builtin
    },
    hook(command) {
      const owners = command ? byCommand.get(command) : undefined
      if (owners?.length === 1) return plugin(owners[0])
      if (owners?.length > 1) return { key: `plugin:${owners.join(' / ')}`, label: owners.join(' / '), kind: 'plugin' }
      if (command && settingsCommands.has(command)) return { key: 'hooks:settings', label: 'Your settings hooks', kind: 'hooks' }
      return { key: 'hooks:other', label: 'Other hooks', kind: 'hooks' }
    },
    mcp(server) {
      for (const name of plugins.keys()) {
        if (server.startsWith(`plugin_${mcpKey(name)}_`)) return plugin(name)
      }
      // claude_ai_* servers are the claude.ai account's connectors.
      const connector = /^claude_ai_(.+)$/.exec(server)
      return connector
        ? { key: `mcp:${server}`, label: `${connector[1].replace(/_/g, ' ')} (claude.ai connector)`, kind: 'mcp' }
        : { key: `mcp:${server}`, label: `${server} (MCP server)`, kind: 'mcp' }
    },
  }
}

// ---- one refresh ---------------------------------------------------------

class SessionReader {
  constructor() {
    this.cache = new JsonlCache()
    this.metas = new Map()
    this.lookups = new Map()
  }

  lookupFor(cwd) {
    const hit = this.lookups.get(cwd)
    if (hit && Date.now() - hit.at < LOOKUP_TTL) return hit.lookup
    const lookup = buildLookup(cwd)
    this.lookups.set(cwd, { at: Date.now(), lookup })
    return lookup
  }

  meta(file) {
    let m
    try {
      m = fs.statSync(file).mtimeMs
    } catch {
      return {}
    }
    const hit = this.metas.get(file)
    if (hit?.m === m) return hit.json
    const json = readJson(file) ?? {}
    this.metas.set(file, { m, json })
    return json
  }

  // Everything buildModel needs for one session, read from disk.
  load(session, planPath) {
    const sessionDir = session.file.slice(0, -'.jsonl'.length)
    const main = this.cache.read(session.file)?.records ?? []
    const keep = new Set([session.file])
    const subagents = subagentFiles(sessionDir).map(s => {
      keep.add(s.file)
      const e = this.cache.read(s.file)
      return { id: s.id, workflowRun: s.workflowRun, meta: this.meta(s.metaFile), records: e?.records ?? [], mtime: e?.mtime ?? 0 }
    })
    this.cache.forget(keep)

    const planTexts = {}
    for (const records of [main, ...subagents.map(s => s.records)]) {
      for (const r of records) {
        if (r.type !== 'assistant') continue
        for (const b of r.message.content) {
          const p = b.type === 'tool_use' ? b.input?.file_path : undefined
          if (p && b.input.plan && !(p in planTexts)) planTexts[p] = planFile(p)?.text
        }
      }
    }
    // Where the session started: a later cd into a book folder doesn't move its .claude/.
    const cwd = main.find(r => r.cwd)?.cwd
    return {
      now: Date.now(),
      sessionId: session.id,
      main,
      subagents,
      workflows: workflowStates(sessionDir),
      planTexts,
      planPath,
      diskPlans: superpowersPlans(cwd ?? session.workspace),
      planModeFile: newestPlanModeFile(),
      history: readHistory(),
      router: readRouter(),
      lookup: this.lookupFor(cwd ?? session.workspace),
      cwd,
    }
  }
}

module.exports = {
  JsonlCache,
  SessionReader,
  buildLookup,
  findAgentFile,
  listSessions,
  liveSessions,
  newestPlanModeFile,
  newestProjectDir,
  parseRouter,
  projectDirFor,
  readAgentDetail,
  readHistory,
  readRouter,
  slug,
  superpowersPlans,
}
