// The reading and model building behind the Plan tab, the status-bar step item
// and the notifications. It runs in a worker thread (worker.js), so parsing a
// 20 MB transcript never stalls the editor; monitor.js falls back to running it
// in place when a worker cannot start. No vscode here.
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { SessionReader, listSessions, readAgentDetail } = require('./sources.js')
const { buildModel } = require('./model.js')

// Plugin verdicts look this many of the project's sessions back, this one included.
const SCAN_SESSIONS = 20
const SCAN_EVERY = 60_000
const SCAN_CACHE = path.join(os.homedir(), '.claude', 'usage-meter', 'scan-cache.json')
const SCAN_KEEP = 300

// What, when unchanged, means the model would come out the same.
function signatureOf(session, planPath, input) {
  return [
    session.file,
    planPath,
    input.main.length,
    ...input.subagents.map(s => `${s.id}:${s.records.length}`),
    ...Object.values(input.planTexts).map(t => t?.length ?? -1),
    ...input.diskPlans.map(d => d.mtime),
    input.planModeFile?.mtime,
    `${input.history?.length}:${input.history?.[input.history.length - 1]?.at}`,
    input.workflows.map(w => `${w.runId}:${w.json?.status}:${(w.json?.workflowProgress ?? []).length}`).join(),
  ].join('|')
}

// One session's plugin rows, as much of them as a cross-session verdict needs.
const summary = rows => rows.map(r => ({ key: r.key, label: r.label, kind: r.kind, verdict: r.verdict, perRequest: r.perRequest, resent: r.resent }))

/**
 * Each source across the sessions given: in how many it was loaded, in how
 * many it was loaded and never used, and what its listings were re-sent in all.
 */
function acrossSessions(sessions) {
  const byKey = {}
  for (const rows of sessions) {
    for (const r of rows) {
      const a = (byKey[r.key] ??= { loaded: 0, unused: 0, used: 0, resent: 0 })
      if (r.perRequest > 0 || r.verdict !== 'idle') a.loaded += 1
      if (r.verdict === 'unused') a.unused += 1
      if (r.verdict === 'used') a.used += 1
      a.resent += r.resent ?? 0
    }
  }
  return byKey
}

class Engine {
  constructor({ cacheFile = SCAN_CACHE, scanSessions = SCAN_SESSIONS } = {}) {
    this.reader = new SessionReader()
    this.cacheFile = cacheFile
    this.scanSessions = scanSessions
    this.scans = this.loadScans()
    this.queue = []
    this.version = 0
  }

  loadScans() {
    try {
      return new Map(Object.entries(JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')).files ?? {}))
    } catch {
      return new Map()
    }
  }

  saveScans() {
    const keep = [...this.scans.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, SCAN_KEEP)
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true })
      fs.writeFileSync(this.cacheFile, JSON.stringify({ version: 1, files: Object.fromEntries(keep) }))
    } catch {
      // a cache only: the next start scans again
    }
  }

  // Queues the project's other recent sessions that changed since they were last summarised.
  queueScan(currentFile) {
    const dir = path.dirname(currentFile)
    if (this.scanDir === dir && Date.now() - this.scannedAt < SCAN_EVERY) return
    this.scanDir = dir
    this.scannedAt = Date.now()
    this.recent = listSessions(dir, this.scanSessions + 1)
      .filter(s => s.file !== currentFile)
      .slice(0, this.scanSessions - 1)
    for (const s of this.recent) {
      const stamp = `${s.size}:${Math.round(s.mtime)}`
      if (this.scans.get(s.file)?.stamp !== stamp && !this.queue.some(q => q.file === s.file)) this.queue.push({ ...s, stamp })
    }
    if (this.queue.length && !this.pumping) {
      this.pumping = true
      setImmediate(() => this.pump())
    }
  }

  // One session per turn of the event loop: a build asked for meanwhile is answered in between.
  pump() {
    const s = this.queue.shift()
    if (!s) {
      this.pumping = false
      this.saveScans()
      return
    }
    let rows = []
    try {
      // A reader of its own, so the session's records are dropped once summarised.
      rows = summary(buildModel(new SessionReader().load({ id: s.id, file: s.file })).sources.rows)
    } catch {
      // unreadable: counted as a session with nothing loaded
    }
    this.scans.set(s.file, { stamp: s.stamp, at: s.mtime, rows })
    this.version += 1
    setImmediate(() => this.pump())
  }

  // Puts each row's cross-session figures beside this session's own.
  attachAcross(model) {
    const recent = (this.recent ?? []).map(s => this.scans.get(s.file)).filter(Boolean)
    const sessions = [summary(model.sources.rows), ...recent.map(x => x.rows)]
    const byKey = acrossSessions(sessions)
    model.sources.across = { sessions: sessions.length, pending: this.queue.length }
    for (const r of model.sources.rows) r.across = byKey[r.key]
  }

  agentDetail({ sessionFile, agentId }) {
    return readAgentDetail(sessionFile, agentId)
  }

  /**
   * Reads what moved and builds the model. `since` is the caller's last
   * signature: when nothing moved and `force` is off, no model is built or sent.
   */
  build({ session, planPath, since, force }) {
    const t0 = Date.now()
    const input = this.reader.load(session, planPath)
    const readMs = Date.now() - t0
    this.queueScan(session.file)
    const signature = `${signatureOf(session, planPath, input)}|scan${this.version}`
    if (!force && since === signature) return { signature, unchanged: true, readMs }
    const model = buildModel(input)
    this.attachAcross(model)
    return { signature, model, readMs, buildMs: Date.now() - t0 - readMs, records: input.main.length, agents: input.subagents.length }
  }
}

module.exports = { Engine, acrossSessions, signatureOf }
