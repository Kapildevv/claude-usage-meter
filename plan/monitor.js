// Follows the workspace's newest Claude Code session for the status-bar step
// item and the notifications, and runs the Plan tab's builds. Every transcript
// read and parse happens in a worker thread (worker.js); this side only stats
// files and watches the project folder, so the editor never waits on a parse.
// No vscode here: extension.js passes in the workspace folders and a logger.
'use strict'
const fs = require('fs')
const path = require('path')
const { Worker } = require('worker_threads')
const { Engine } = require('./engine.js')
const { listSessions, newestProjectDir, projectDirFor } = require('./sources.js')

const CHECK = 5000 // the cheap size check, for when the folder watch misses something
const SETTLE = 400 // file events come in bursts; one check after they settle
const FORCE = 30_000 // a working session is rebuilt this often anyway: timers, and "working" turning "stopped"

const statSize = file => {
  try {
    const st = fs.statSync(file)
    return `${st.size}:${Math.round(st.mtimeMs)}`
  } catch {
    return '-'
  }
}

const names = dir => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

// Sizes of everything a session's model reads: the transcript, each sub-agent's
// (workflow runs included) and the workflow state files. Stats only, no reads.
function fingerprint(file) {
  const dir = file.slice(0, -'.jsonl'.length)
  const parts = [statSize(file)]
  const scan = d => {
    for (const f of names(d)) {
      if (f.isFile() && f.name.endsWith('.jsonl')) parts.push(`${f.name}=${statSize(path.join(d, f.name))}`)
      else if (f.isDirectory()) scan(path.join(d, f.name))
    }
  }
  scan(path.join(dir, 'subagents'))
  for (const f of names(path.join(dir, 'workflows'))) parts.push(`${f.name}=${statSize(path.join(dir, 'workflows', f.name))}`)
  return parts.join('|')
}

class Monitor {
  constructor({ folders, log = () => {}, workerFile = path.join(__dirname, 'worker.js') }) {
    this.folders = folders
    this.log = log
    this.workerFile = workerFile
    this.pending = new Map()
    this.seq = 0
    this.modelListeners = new Set()
    this.changeListeners = new Set()
    this.logged = new Set()
  }

  // ---- the worker ------------------------------------------------------

  startWorker() {
    if (this.worker || this.inline) return
    try {
      this.worker = new Worker(this.workerFile)
      this.worker.unref()
      this.worker.on('message', ({ id, ok, value, error }) => {
        const p = this.pending.get(id)
        if (!p) return
        this.pending.delete(id)
        ok ? p.resolve(value) : p.reject(new Error(error))
      })
      const fail = err => {
        // Shutting down: the worker was stopped on purpose, and the log may be gone already.
        if (this.disposed) return
        this.log(`Worker thread stopped (${err?.message ?? err}); reading in the extension host from now on.`)
        this.worker = undefined
        this.inline = new Engine()
        for (const p of this.pending.values()) p.reject(new Error('worker stopped'))
        this.pending.clear()
      }
      this.worker.on('error', fail)
      this.worker.on('exit', code => code !== 0 && this.worker && fail(new Error(`exit ${code}`)))
    } catch (err) {
      this.log(`No worker thread (${err?.message ?? err}); reading in the extension host.`)
      this.inline = new Engine()
    }
  }

  request(op, args) {
    this.startWorker()
    if (this.inline) {
      try {
        return Promise.resolve(this.inline[op](args))
      } catch (err) {
        return Promise.reject(err)
      }
    }
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.worker.postMessage({ id, op, args })
    })
  }

  /** One build for any caller (the tab passes its own session and plan choice). */
  async build(session, planPath, since, force) {
    const res = await this.request('build', { session: { id: session.id, file: session.file, workspace: session.workspace }, planPath, since, force })
    if (res.model && !this.logged.has(session.file)) {
      this.logged.add(session.file)
      this.log(
        `Read ${session.id.slice(0, 8)} "${res.model.title ?? ''}": ${res.records.toLocaleString()} records, ${res.agents} sub-agents in ${res.readMs + res.buildMs} ms ` +
          `(read ${res.readMs}, build ${res.buildMs}) ${this.inline ? 'in the extension host' : 'in a worker thread'}.`,
      )
    }
    return res
  }

  // ---- following the newest session ----------------------------------

  // The workspace folder whose sessions moved last; any project's newest if none match.
  projectDir() {
    let best
    for (const f of this.folders()) {
      const dir = projectDirFor(f)
      const s = dir && listSessions(dir, 1)[0]
      if (s && (!best || s.mtime > best.mtime)) best = { dir, mtime: s.mtime }
    }
    return best?.dir ?? newestProjectDir()
  }

  onModel(fn) {
    this.modelListeners.add(fn)
    if (this.model) fn(this.model, this.session)
    return { dispose: () => this.modelListeners.delete(fn) }
  }

  // Fires after file events settle (or a size check saw movement): the tab refreshes then.
  onChange(fn) {
    this.changeListeners.add(fn)
    return { dispose: () => this.changeListeners.delete(fn) }
  }

  get watching() {
    return this.watcher !== undefined
  }

  watch(dir) {
    if (this.watchedDir === dir) return
    this.watcher?.close()
    this.watcher = undefined
    this.watchedDir = dir
    if (!dir) return
    try {
      this.watcher = fs.watch(dir, { recursive: true }, () => this.schedule())
      this.watcher.on('error', () => {
        this.watcher?.close()
        this.watcher = undefined
      })
    } catch {
      this.watcher = undefined // the size check carries on alone
    }
  }

  schedule() {
    clearTimeout(this.settle)
    this.settle = setTimeout(() => this.tick('watch'), SETTLE)
  }

  async tick(reason) {
    if (this.busy) {
      this.again = true
      return
    }
    this.busy = true
    try {
      const dir = this.projectDir()
      this.watch(dir)
      const session = dir && listSessions(dir, 1)[0]
      if (!session) {
        if (this.session) {
          this.session = undefined
          this.model = undefined
          for (const fn of this.modelListeners) fn(undefined, undefined)
        }
        return
      }
      session.workspace = this.folders()[0]
      const fp = fingerprint(session.file)
      const moved = fp !== this.fp || session.file !== this.session?.file
      const due = this.model && this.model.state !== 'idle' && Date.now() - this.builtAt > FORCE
      // Any file event may concern the session the tab shows, newest or not; the build after it is cheap.
      if (moved || reason === 'watch') for (const fn of this.changeListeners) fn(reason)
      if (!moved && !due) return
      this.fp = fp
      const same = session.file === this.session?.file
      const res = await this.build(session, undefined, same ? this.signature : undefined, due)
      this.builtAt = Date.now()
      this.signature = res.signature
      if (!res.model) return
      this.session = session
      this.model = res.model
      for (const fn of this.modelListeners) fn(res.model, session)
    } catch (err) {
      this.log(`Could not read the session: ${err?.message ?? err}`)
    } finally {
      this.busy = false
      if (this.again) {
        this.again = false
        setTimeout(() => this.tick('again'), 0)
      }
    }
  }

  start() {
    this.tick('start')
    this.timer = setInterval(() => this.tick('check'), CHECK)
  }

  dispose() {
    this.disposed = true
    clearInterval(this.timer)
    clearTimeout(this.settle)
    this.watcher?.close()
    // Unhooked before it stops, so its exit is not mistaken for a crash (that used to
    // log "Worker thread stopped" into an output channel already closed: an uncaught error).
    const worker = this.worker
    this.worker = undefined
    worker?.removeAllListeners()
    worker?.terminate().catch(() => undefined)
    for (const p of this.pending.values()) p.reject(new Error('monitor disposed'))
    this.pending.clear()
    this.modelListeners.clear()
    this.changeListeners.clear()
  }
}

module.exports = { Monitor, fingerprint }
