// The office manager: watches the tabs and agents of every repository and tells the owner what needs attention. It gives no
// orders. Who waits, who is silent and who did not finish is known without Claude and shown at once. For the rest (two agents
// on one job, what matters most) Claude is asked when something new has happened. What keeps that small:
//   - at most one call in GAP and a number a day the user sets, over all windows, only while the tab is visible
//   - a small model, and names, job titles, the name of a tool and times only: about 2,000 tokens a call
// The call has no tools, so nothing in a title can make it act; its answer is shown as plain text.
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Calls, GAP, PATIENCE } = require('./huddle.js')
const { WAITS } = require('./model.js')
const { describe } = require('./office-state.js')

const SILENT = 10 * 60_000 // no sign of life for this long: it may be stuck
const SETTLE = 5_000 // jobs given together come within a second, and some questions are answered at once
const MAX = 300 // characters of an answer
const DIR = path.join(os.homedir(), '.claude', 'usage-meter', 'manager') // robot/sources.js leaves sessions in here out
const RULES = path.join(os.homedir(), '.claude', 'agents', 'office-manager.md') // the same text rules the agent of that name

/** An agent file without its header. */
const rulesIn = text => text.replace(/^\uFEFF/, '').replace(/\r/g, '').replace(/^---\n[\s\S]*?\n---(\n|$)/, '').trim()

const silent = (r, now) => r.state === 'working' && now - r.wroteAt >= SILENT

/** What can be said without asking, the most urgent first. The page puts it into words, with the times. */
function factsOf(offices, now) {
  const agents = (kind, is) => offices.flatMap(o => o.runs.filter(is).map(r => ({ key: `${kind}:${r.id}`, kind, repo: o.label, who: r.type, task: r.label, since: r.wroteAt })))
  return [
    ...offices.flatMap(o => o.tabs.filter(t => t.status === 'waiting').map(t => ({ key: `waits:${t.id}`, kind: 'waits', repo: o.label, who: t.title || 'a tab', needs: WAITS[t.waitingFor] ?? 'you' }))),
    ...agents('lost', r => r.lost),
    ...agents('silent', r => silent(r, now)),
  ]
}

/** What the manager could speak about, by name and never by age: a key that was not there before is news. */
function keysOf(offices, now) {
  const together = offices.map(o => o.runs.filter(r => r.state === 'working')).filter(runs => runs.length > 1) // one agent alone is on nobody's job
  return [...factsOf(offices, now).map(f => f.key), ...together.flat().map(r => `work:${r.id}`)]
}

const cut = text => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length <= MAX ? line : `${line.slice(0, MAX - 1)}…`
}

class Manager extends Calls {
  constructor(options) {
    super({ dir: DIR, ...options })
    this.rules = options?.rules ?? (() => rulesIn(fs.readFileSync(RULES, 'utf8')))
    this.news = ''
  }

  /** What the page can show. Asks Claude when there is news and it is time, and calls `changed` with the answer. */
  look(offices, { limit }) {
    const now = this.now()
    const facts = factsOf(offices, now)
    const keys = keysOf(offices, now)
    const { calls, tokens, last, kept } = this.today()
    const newest = kept[0]
    if (last !== this.heard) for (const k of newest?.about ?? []) this.seen?.add(k) // another window may have asked
    this.heard = last
    this.seen ??= new Set(keys) // so it was when the tab was opened
    for (const k of this.seen) if (!keys.includes(k)) this.seen.delete(k)
    const news = keys.filter(k => !this.seen.has(k)).join(' ')
    if (news !== this.news) Object.assign(this, { news, since: now })

    const calling = newest && !newest.said && !newest.why && now - last < 1.5 * PATIENCE
    const asks = news && now - this.since >= SETTLE && calls < limit && now - last >= GAP && this.speak(offices, keys, now)
    const said = kept.find(r => r.said)
    const holds = said && said.about.every(k => keys.includes(k)) && facts.every(f => said.about.includes(f.key))
    return {
      facts: facts.map(({ key, ...f }) => f),
      say: holds ? 'word' : facts.length ? 'facts' : 'calm',
      word: said && { text: said.said, at: said.at },
      calling: Boolean(calling || asks),
      why: newest?.why ?? this.fault,
      calls: calls + (asks ? 1 : 0),
      tokens,
      limit,
    }
  }

  /** Whether a call was started. What could not be asked is not tried again until there is something new. */
  speak(offices, about, at) {
    this.fault = undefined
    for (const k of about) this.seen.add(k)
    const file = path.join(this.dir, `say-${Math.floor(at / GAP)}.json`)
    let system = ''
    try {
      system = this.rules()
    } catch {} // said below
    try {
      if (!system) throw new Error('Its rules (~/.claude/agents/office-manager.md) were not found.')
      if (!this.claim(file, { at, about })) return false
    } catch (err) {
      this.fault = err.message
      return false
    }
    this.keep(file, { at, about }, async () => {
      const { text, tokensIn, tokensOut } = await this.ask({ system, input: describe(offices, at), cwd: this.dir })
      return { said: cut(text), tokens: tokensIn + tokensOut }
    })
    return true
  }
}

module.exports = { MAX, Manager, SETTLE, SILENT, factsOf, keysOf, rulesIn }
