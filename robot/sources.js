// What the Robot tab reads. Read-only, all of it on this computer:
//   ~/.claude/sessions/<pid>.json   Claude Code's registry of running sessions
//   ~/.claude/projects/<slug>/<session>.jsonl   the last 256 KB, for title, context and model
//   git status                       of each folder a session works in, counts only
// Nothing is written, nothing is sent anywhere, and no file name, command or
// message text leaves this file: only titles, folder names, status words and numbers.
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn } = require('child_process')

const CLAUDE = path.join(os.homedir(), '.claude')
const TAIL = 256 * 1024
const GIT_TTL = 30_000
const GIT_TIMEOUT = 20_000
const SESSION_ID = /^[0-9a-f][0-9a-f-]{7,63}$/i

const readJson = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}
const names = dir => {
  try {
    return fs.readdirSync(dir)
  } catch {
    return []
  }
}
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/**
 * Whether a process exists. Signal 0 sends nothing: Node only asks the system
 * whether the pid is there. No other signal is ever passed here; the test file
 * holds that line to exactly `(pid, 0)`.
 */
function pidAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    // No permission to signal it still means it exists.
    return err?.code === 'EPERM'
  }
}

// Session file -> its last record. Claude Code seems to write these in place, so a look can catch half of one.
const lastGood = new Map()

/**
 * The running sessions, from the registry. Whitelisted fields only: a record
 * also holds a messaging socket path and bridge ids, which stay in the file.
 * A pid can be reused after a crash; the stale record then shows as a tab
 * until Claude Code removes it. A spare (a process Claude Code starts ahead of
 * the next tab) is not a tab: the program reads the flag as `spare === true`
 * and passes over such records itself (build 2.1.336).
 */
function readSessions(home = CLAUDE, alive = pidAlive) {
  const dir = path.join(home, 'sessions')
  // The Office tab's own short calls (office/huddle.js, office/manager.js).
  const own = ['huddles', 'manager'].map(name => path.resolve(home, 'usage-meter', name).toLowerCase())
  const out = []
  const files = names(dir)
  for (const file of lastGood.keys()) if (path.dirname(file) === dir && !files.includes(path.basename(file))) lastGood.delete(file)
  for (const name of files) {
    if (!name.endsWith('.json')) continue
    const file = path.join(dir, name)
    const rec = readJson(file) ?? lastGood.get(file)
    if (!rec || typeof rec !== 'object') continue
    lastGood.set(file, rec)
    if (rec.spare === true) continue
    if (!Number.isInteger(rec.pid) || rec.pid <= 0) continue
    if (typeof rec.sessionId !== 'string' || !SESSION_ID.test(rec.sessionId)) continue
    if (typeof rec.cwd !== 'string' || !rec.cwd) continue
    if (own.includes(path.resolve(rec.cwd).toLowerCase())) continue
    if (!alive(rec.pid)) continue
    const status = rec.status === 'busy' || rec.status === 'waiting' ? rec.status : 'idle'
    out.push({
      id: rec.sessionId,
      cwd: rec.cwd,
      name: typeof rec.name === 'string' ? rec.name.slice(0, 90) : '',
      status,
      // Why it waits ('permission prompt', 'input needed', ...); model.js shows known words only.
      waitingFor: status === 'waiting' && typeof rec.waitingFor === 'string' ? rec.waitingFor.slice(0, 40) : '',
      last: num(rec.statusUpdatedAt) || num(rec.updatedAt) || num(rec.startedAt),
      startedAt: num(rec.startedAt), // when its process started: the Office tab's test for a dead agent
    })
  }
  return out
}

// Claude Code names a project's folder after its path with every non-alphanumeric as '-'.
const slug = dir => dir.replace(/[^A-Za-z0-9]/g, '-')

function transcriptFor(home, cwd, id) {
  return path.join(home, 'projects', slug(cwd), `${id}.jsonl`)
}

function readTail(file, size) {
  const n = Math.min(size, TAIL)
  const buf = Buffer.alloc(n)
  const fd = fs.openSync(file, 'r')
  try {
    fs.readSync(fd, buf, 0, n, size - n)
  } finally {
    fs.closeSync(fd)
  }
  return buf.toString('utf8')
}

/** Title, context size and model from the end of a transcript; `cut` means the first line is a fragment. */
function parseTail(text, cut) {
  const lines = text.split('\n')
  if (cut) lines.shift()
  let title
  let ctx
  let model
  // The title is the one Claude Code wrote for the tab. The `last-prompt` record beside it is what the person
  // typed and is never read: a tab without a title shows its session name instead (model.js).
  for (let i = lines.length - 1; i >= 0 && (title === undefined || ctx === undefined); i--) {
    const line = lines[i]
    const kind = line.includes('"type":"ai-title"') ? 'title' : line.includes('"type":"assistant"') ? 'reply' : undefined
    if (!kind || (kind === 'reply' && ctx !== undefined) || (kind === 'title' && title !== undefined)) continue
    let rec
    try {
      rec = JSON.parse(line)
    } catch {
      continue
    }
    if (kind === 'title' && rec.type === 'ai-title' && typeof rec.aiTitle === 'string') title = rec.aiTitle
    else if (kind === 'reply' && rec.type === 'assistant' && !rec.isSidechain && rec.message?.usage) {
      // What the next request re-reads: fresh input plus both cache counters. A sub-agent's reply is not this tab's.
      const u = rec.message.usage
      ctx = num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens)
      if (typeof rec.message.model === 'string' && !rec.message.model.startsWith('<')) model = rec.message.model
    }
  }
  return { title: title ? title.replace(/\s+/g, ' ').trim().slice(0, 90) : undefined, ctx, model }
}

const facts = new Map() // transcript -> { size, info }: a file that did not grow is not read again

function tabFacts(file) {
  let st
  try {
    st = fs.statSync(file)
  } catch {
    return {}
  }
  const hit = facts.get(file)
  if (hit?.size === st.size) return hit.info
  let info = {}
  try {
    info = parseTail(readTail(file, st.size), st.size > TAIL)
  } catch {}
  // A tail that is one long tool result has no reply in it: keep what was read before.
  if (hit) info = { title: info.title ?? hit.info.title, ctx: info.ctx ?? hit.info.ctx, model: info.model ?? hit.info.model }
  facts.set(file, { size: st.size, info })
  return info
}

/** Runs git read-only (no index lock), streaming stdout; `done(error?)` is called once. */
function runGit(args, onChunk, done) {
  let finished = false
  let stderr = ''
  let timer
  const finish = error => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    done(error)
  }
  let child
  try {
    child = spawn('git', args, { env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (err) {
    finish(String(err?.code ?? err?.message ?? err))
    return
  }
  // Only this function's own git child is ever stopped, and only when it hangs.
  timer = setTimeout(() => {
    try {
      child.kill()
    } catch {}
    finish('git timed out')
  }, GIT_TIMEOUT)
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', onChunk)
  child.stderr.on('data', piece => (stderr = (stderr + piece).slice(-400)))
  child.on('error', err => finish(err?.code === 'ENOENT' ? 'git not found' : String(err?.code ?? err?.message ?? err)))
  child.on('close', code => {
    if (code === 0) return finish()
    const lines = stderr.trim().split('\n')
    finish((lines[lines.length - 1] || `git exited ${code}`).replace(/^fatal:\s*/, '').slice(0, 120))
  })
}

/** Branch, ahead/behind and counts from one `git status`. Entries are counted as they stream, never kept. */
function gitStatus(root, run = runGit) {
  return new Promise(resolve => {
    const res = { branch: '', ahead: 0, behind: 0, total: 0, staged: 0, fresh: 0 }
    let rest = ''
    let skip = false
    const entry = e => {
      if (!e) return
      if (skip) {
        skip = false // -z puts a rename's old name in the next field
        return
      }
      if (e.startsWith('## ')) {
        const head = e.slice(3)
        res.branch = head.split('...')[0].split(' [')[0].replace('No commits yet on ', '')
        res.ahead = Number(/ahead (\d+)/.exec(head)?.[1] ?? 0)
        res.behind = Number(/behind (\d+)/.exec(head)?.[1] ?? 0)
        return
      }
      const x = e[0]
      if (x === 'R' || x === 'C') skip = true
      res.total++
      if (e.startsWith('??')) res.fresh++
      else if (x !== ' ' && x !== '!') res.staged++
    }
    run(
      ['-C', root, 'status', '--porcelain=v1', '-b', '-z', '--untracked-files=all'],
      chunk => {
        const parts = (rest + chunk).split('\0')
        rest = parts.pop()
        parts.forEach(entry)
      },
      error => {
        if (error) return resolve({ error })
        entry(rest)
        resolve(res)
      },
    )
  })
}

function gitTop(cwd, run = runGit) {
  return new Promise(resolve => {
    let out = ''
    run(['-C', cwd, 'rev-parse', '--show-toplevel'], chunk => (out += chunk), error => resolve(error || !out.trim() ? undefined : path.resolve(out.trim())))
  })
}

const key = p => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))

class Reader {
  constructor({ home = CLAUDE, alive = pidAlive, run = runGit, now = Date.now } = {}) {
    Object.assign(this, { home, alive, run, now })
    this.tops = new Map() // cwd -> its repository's top folder, or undefined when it is not one
    this.git = new Map() // top -> { at, data }
  }

  /**
   * What model.js builds from. With `git: false` (the status bar item) no
   * process is started and no repository is returned, not even one read a
   * moment ago: a count of unknown age would differ from window to window.
   */
  async snapshot({ git = true } = {}) {
    const errors = []
    let sessions = []
    try {
      sessions = readSessions(this.home, this.alive)
    } catch (err) {
      errors.push(`sessions: ${err?.code ?? 'unreadable'}`)
    }
    const tabs = []
    const roots = new Map() // key -> top folder
    for (const s of sessions) {
      const k = key(s.cwd)
      if (git && !this.tops.has(k)) this.tops.set(k, await gitTop(s.cwd, this.run))
      const top = this.tops.get(k)
      if (top) roots.set(key(top), top)
      const f = tabFacts(transcriptFor(this.home, s.cwd, s.id))
      tabs.push({ id: s.id, name: s.name, title: f.title, repo: path.basename(top ?? s.cwd), root: top ? key(top) : undefined, status: s.status, waitingFor: s.waitingFor, ctx: f.ctx, model: f.model, last: s.last })
    }
    const repos = []
    for (const [k, top] of git ? roots : []) {
      let hit = this.git.get(k)
      if (!hit || this.now() - hit.at >= GIT_TTL) {
        hit = { at: this.now(), data: await gitStatus(top, this.run) }
        this.git.set(k, hit)
      }
      repos.push({ root: k, label: path.basename(top), ...hit.data })
    }
    return { tabs, repos, errors, now: this.now() }
  }
}

module.exports = { GIT_TTL, Reader, gitStatus, gitTop, parseTail, pidAlive, readSessions, runGit, tabFacts, transcriptFor }
