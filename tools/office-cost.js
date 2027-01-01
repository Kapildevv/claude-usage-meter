// node tools/office-cost.js <this folder> <empty folder> [folder of another version] [rounds]: how much processor time the office costs to draw, in a real
// browser without a graphics card. Two scenes of 4.5 s: `work`, seven agents at their desks, and `walk`, people going for a coffee while they wait for the others. By day and by night, and
// for another version (a folder with its own media/, for example `git worktree add <folder> HEAD`) to compare with. It counts the processor time of the
// browser's own processes, which other programs disturb less than a stopwatch or a frame counter. They still do: rounds differed by up to a quarter while
// another program held the computer at 85%. Take several rounds and compare the ranges.
const fs = require('fs')
const [, , X, T, OTHER, ROUNDS] = process.argv
const { chromium } = require(process.env.USERPROFILE + '/.claude/tools/browser-upload/node_modules/playwright-core')
const { buildOffice } = require(X + '/office/model.js')

const body = /<body[\s\S]*<\/main>/.exec(fs.readFileSync(X + '/office/panel.js', 'utf8'))[0]
const colours = { foreground: '#cccccc', descriptionForeground: '#9d9d9d', 'editor-background': '#1f1f1f', 'panel-border': '#2b2b2b', 'dropdown-background': '#313131', 'dropdown-foreground': '#cccccc', 'dropdown-border': '#3c3c3c', 'charts-green': '#89d185', 'charts-red': '#f14c4c', 'charts-yellow': '#cca700', 'charts-blue': '#3794ff', 'font-family': 'Segoe UI', 'font-size': '13px' }
const page = (name, from) => {
  const vars = Object.entries(colours).map(([k, v]) => `--vscode-${k}:${v}`).join(';')
  fs.writeFileSync(`${T}/cost-${name}.html`, `<!doctype html><html><head><meta charset=utf-8><style>:root{${vars}}</style><link rel=stylesheet href="file:///${from}/media/plan.css"><link rel=stylesheet href="file:///${from}/media/office.css"></head>${body.replace('class="office"', 'class="office vscode-dark"')}<script>window.acquireVsCodeApi=()=>({postMessage(){}})</script><script src="file:///${from}/media/office.js"></script></body></html>`)
  return `file:///${T}/cost-${name}.html`
}
const versions = [['this folder, day', page('this', X), 11], ['this folder, night', page('this', X), 22], ...(OTHER ? [['the other version', page('other', OTHER), 11]] : [])]

const NOW = 1_800_000_000_000
const roster = ['ceo', 'code-fixer', 'code-reviewer', 'dashboard-designer', 'data-analyst', 'flutter-architect', 'flutter-frontend-designer', 'handoff-writer', 'qa-tester', 'reconciliation-expert', 'release-engineer', 'researcher'].map(name => ({ name, about: '', lead: name === 'ceo' }))
const TOOLS = ['Edit', 'Read', 'Bash', 'Grep', undefined, 'mcp__site__open', 'PowerShell']
const atWork = TOOLS.map((tool, i) => ({ id: `r${i}`, type: roster[i + 1].name, label: 'A job', tab: 't1', state: 'working', startedAt: NOW - 600e3, wroteAt: NOW, tool, messages: [] }))
// work: everyone sits and works. walk: three minutes later others have their coffee break, so some go and some come back.
const waiting = roster.slice(1).map((a, i) => ({ id: `d${i}`, type: a.name, label: 'A job', tab: 't1', state: 'done', startedAt: NOW - 600e3, endedAt: NOW - 300e3 }))
const long = [{ ...atWork[0], id: 'long', type: 'general-purpose' }]
const scenes = { work: [[0, atWork]], walk: [[0, long, waiting], [3 * 60e3, long, waiting]] }

;(async () => {
  const browser = await chromium.launch()
  const sys = await browser.newBrowserCDPSession()
  const used = async () => new Map((await sys.send('SystemInfo.getProcessInfo')).processInfo.map(p => [p.id, p.cpuTime]))
  const out = {}
  for (let round = 0; round < (+ROUNDS || 1); round++) for (const [scene, looks] of Object.entries(scenes)) for (const [name, url, hour] of versions) {
    const p = await browser.newPage({ viewport: { width: 960, height: 900 } })
    await p.addInitScript(h => { Date.prototype.getHours = () => h; Date.prototype.getMinutes = () => 0 }, hour)
    await p.goto(url)
    const memory = {}
    const send = ([ms, runs, past = []]) => p.evaluate(m => window.postMessage({ type: 'office', model: m }, '*'), buildOffice({ repo: { key: 'k', label: 'shop-app' }, repos: [{ key: 'k', label: 'shop-app', tabs: 1 }], roster, tabs: [{ id: 't1', title: 'Ship it', role: 'ceo', status: 'busy', startedAt: 1 }], runs, past, lastJobs: {}, manager: { facts: [], say: 'calm', calls: 0, tokens: 0, limit: 60 }, now: NOW + ms }, memory))
    for (const look of looks.slice(0, -1)) await send(look)
    if (looks.length === 1) await send(looks[0])
    await p.waitForTimeout(600)
    const before = await used()
    if (looks.length > 1) await send(looks.at(-1))
    await p.waitForTimeout(4500)
    const after = await used()
    let seconds = 0
    for (const [id, t] of after) if (before.has(id)) seconds += t - before.get(id)
    ;((out[scene] ??= {})[name] ??= []).push(+seconds.toFixed(2))
    await p.close()
  }
  await Promise.race([browser.close(), new Promise(done => setTimeout(done, 5000))])
  for (const [scene, by] of Object.entries(out)) for (const [name, all] of Object.entries(by)) console.log(`${scene}, ${name}: ${(all.reduce((s, x) => s + x, 0) / all.length).toFixed(2)} s of processor time in 4.5 s (${all.join(', ')})`)
  process.exit(0)
})().catch(err => {
  console.log(`FAILED ${err.message.split('\n')[0]}`)
  process.exit(1)
})
