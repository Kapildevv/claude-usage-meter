// node --test plan/sources.test.js
const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { buildLookup, liveSessions } = require('./sources.js')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-meter-sources-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))

const put = (file, body = '') => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body))
  return file
}
const hooks = (...commands) => ({ hooks: { SessionStart: [{ hooks: commands.map(c => ({ type: 'command', ...(typeof c === 'string' ? { command: c } : c) })) }] } })

// A fake ~/.claude: three installed plugins (one switched off), a mod named in
// CLAUDE_CODE_PLUGIN_DIRS, a user skill, commands and agent, and a project whose
// own settings switch one plugin off, the way pdf-guide-creator does in its repo.
const claude = path.join(root, 'home', '.claude')
const cache = path.join(root, 'cache')
const toolkit = path.join(cache, 'toolkit')
const quiet = path.join(cache, 'quiet')
const twin = path.join(cache, 'twin')
const mod = path.join(root, 'mods', 'meter')
const cwd = path.join(root, 'project')

put(path.join(toolkit, '.claude-plugin', 'plugin.json'), { name: 'toolkit', hooks: './more-hooks.json' })
put(path.join(toolkit, 'hooks', 'hooks.json'), hooks({ command: 'node route.js', statusMessage: 'Routing plugins' }, 'shared.sh'))
put(path.join(toolkit, 'more-hooks.json'), hooks('node extra.js'))
put(path.join(quiet, '.claude-plugin', 'plugin.json'), { name: 'quiet' })
put(path.join(quiet, 'hooks', 'hooks.json'), hooks('quiet.sh'))
put(path.join(twin, '.claude-plugin', 'plugin.json'), { name: 'twin', hooks: hooks('twin.sh') })
put(path.join(twin, 'hooks', 'hooks.json'), hooks('shared.sh'))
put(path.join(mod, '.claude-plugin', 'plugin.json'), { name: 'meter' })
put(path.join(mod, 'hooks', 'hooks.json'), hooks('node meter-hook.js'))

put(path.join(claude, 'settings.json'), {
  enabledPlugins: { 'toolkit@market': true, 'quiet@market': false, 'twin@market': true },
  // The second folder has no manifest and is skipped.
  env: { CLAUDE_CODE_PLUGIN_DIRS: [mod, path.join(root, 'mods', 'nothing')].join(path.delimiter) },
  hooks: hooks('node my-own-hook.js'),
})
put(path.join(claude, 'plugins', 'installed_plugins.json'), {
  version: 2,
  plugins: { 'toolkit@market': [{ installPath: toolkit }], 'quiet@market': [{ installPath: quiet }], 'twin@market': [{ installPath: twin }] },
})
put(path.join(claude, 'skills', 'notes', 'SKILL.md'), '# notes')
put(path.join(claude, 'commands', 'standup.md'), '# standup')
put(path.join(claude, 'commands', 'team', 'sync.md'), '# sync')
put(path.join(claude, 'agents', 'helper.md'), '# helper')

put(path.join(cwd, '.claude', 'settings.json'), { enabledPlugins: { 'twin@market': false } })
put(path.join(cwd, '.claude', 'skills', 'draft', 'SKILL.md'), '# draft')
put(path.join(cwd, '.claude', 'commands', 'ebook', 'new.md'), '# new')
put(path.join(cwd, '.claude', 'workflows', 'gate4-review.js'), '')
put(path.join(cwd, '.claude', 'agents', 'auditor', 'auditor.md'), '# auditor')

const plugin = name => ({ key: `plugin:${name}`, label: name, kind: 'plugin' })

test('buildLookup reads the given home folder: enabled plugins, the project override and the mod', () => {
  assert.deepEqual(buildLookup(cwd, claude).plugins.sort(), ['meter', 'toolkit'])
  // Without a project the user settings stand, so twin is on.
  assert.deepEqual(buildLookup(undefined, claude).plugins.sort(), ['meter', 'toolkit', 'twin'])
})

test('lookup.skill: plugin prefix, project, user, account and built-in', () => {
  const lookup = buildLookup(cwd, claude)
  assert.deepEqual(lookup.skill('toolkit:do-thing'), plugin('toolkit'))
  for (const name of ['draft', 'ebook:new', 'gate4-review']) assert.equal(lookup.skill(name).kind, 'project', name)
  for (const name of ['notes', 'standup', 'team:sync']) assert.equal(lookup.skill(name).kind, 'user', name)
  assert.deepEqual(lookup.skill('anthropic-skills:docs'), { key: 'account:anthropic-skills', label: 'Claude.ai account skills', kind: 'account' })
  assert.equal(lookup.skill('elsewhere:thing').label, 'elsewhere')
  assert.equal(lookup.skill('init').kind, 'builtin')
  // The project's skills only count when there is a project.
  assert.equal(buildLookup(undefined, claude).skill('draft').kind, 'builtin')
})

test('lookup.agent: plugin prefix, a nested project agent, a user agent and built-in', () => {
  const lookup = buildLookup(cwd, claude)
  assert.deepEqual(lookup.agent('toolkit:reviewer'), plugin('toolkit'))
  assert.equal(lookup.agent('auditor').kind, 'project')
  assert.equal(lookup.agent('helper').kind, 'user')
  assert.equal(lookup.agent('Explore').kind, 'builtin')
})

test('lookup.hook: by command or status message, from hooks.json, a manifest path or inline hooks', () => {
  const lookup = buildLookup(cwd, claude)
  assert.deepEqual(lookup.hook('Routing plugins'), plugin('toolkit'))
  assert.deepEqual(lookup.hook('node route.js'), plugin('toolkit'))
  assert.deepEqual(lookup.hook('node extra.js'), plugin('toolkit'))
  assert.deepEqual(lookup.hook('node meter-hook.js'), plugin('meter'))
  // twin is off in this project, so only toolkit runs shared.sh here.
  assert.deepEqual(lookup.hook('shared.sh'), plugin('toolkit'))
  assert.equal(lookup.hook('twin.sh').key, 'hooks:other')
  assert.equal(lookup.hook('quiet.sh').key, 'hooks:other')
  assert.equal(lookup.hook('node my-own-hook.js').key, 'hooks:settings')
  assert.equal(lookup.hook(undefined).key, 'hooks:other')

  const everywhere = buildLookup(undefined, claude)
  assert.deepEqual(everywhere.hook('twin.sh'), plugin('twin'))
  assert.deepEqual(everywhere.hook('shared.sh'), { key: 'plugin:toolkit / twin', label: 'toolkit / twin', kind: 'plugin' })
})

test('lookup.mcp: plugin servers, the mod, claude.ai connectors and plain servers', () => {
  const lookup = buildLookup(cwd, claude)
  assert.deepEqual(lookup.mcp('plugin_toolkit_db'), plugin('toolkit'))
  assert.deepEqual(lookup.mcp('plugin_meter_feed'), plugin('meter'))
  assert.deepEqual(lookup.mcp('claude_ai_Claude_Docs'), { key: 'mcp:claude_ai_Claude_Docs', label: 'Claude Docs (claude.ai connector)', kind: 'mcp' })
  assert.deepEqual(lookup.mcp('voicebox'), { key: 'mcp:voicebox', label: 'voicebox (MCP server)', kind: 'mcp' })
})

// ---- live sessions ------------------------------------------------------

const projects = path.join(root, 'projects')
const work = path.join(root, 'work', 'book-project')
const session = (dir, id, records, ageMs) => {
  const file = put(path.join(projects, dir, `${id}.jsonl`), `${records.map(r => JSON.stringify(r)).join('\n')}\n`)
  const t = (Date.now() - ageMs) / 1000
  fs.utimesSync(file, t, t)
}
const user = (content, extra = {}) => ({ type: 'user', cwd: work, ...extra, message: { role: 'user', content } })
const assistant = stop => ({ type: 'assistant', cwd: work, message: { stop_reason: stop, content: [{ type: 'text', text: 'ok' }] } })

session('B--work-book-project', 'idle-one', [
  // Pushes the start of the file out of the 64 KB tail: the cut first line must not matter.
  user('x'.repeat(70_000)),
  { type: 'ai-title', aiTitle: 'Fix the "spine" overrun' },
  assistant('end_turn'),
  user('<system-reminder>', { isMeta: true }),
], 60_000)
session('B--work-book-project', 'working-one', [
  user('run the tests'),
  { type: 'last-prompt', lastPrompt: 'run the tests' },
  assistant('tool_use'),
  user([{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]),
], 5_000)
session('C--other', 'untitled-session', [{ type: 'assistant', message: { stop_reason: 'end_turn', content: [] } }], 120_000)
session('C--other', 'stale', [assistant('end_turn')], 20 * 60_000)
put(path.join(projects, 'C--other', 'notes.txt'), 'not a session')
put(path.join(projects, 'C--other', 'untitled-session', 'subagents', 'agent-a.jsonl'), '')

test('liveSessions: newest first, idle or working read from the tail, stale ones left out', () => {
  const live = liveSessions(15 * 60_000, projects)
  assert.deepEqual(
    live.map(s => [s.id, s.state, s.project, s.title]),
    [
      ['working-one', 'working', 'book-project', 'run the tests'],
      ['idle-one', 'idle', 'book-project', 'Fix the "spine" overrun'],
      // No cwd or title in the transcript: the folder name and the id stand in.
      ['untitled-session', 'idle', 'C--other', 'untitled'],
    ],
  )
  assert.equal(live[0].file, path.join(projects, 'B--work-book-project', 'working-one.jsonl'))
  assert.deepEqual(liveSessions(90_000, projects).map(s => s.id), ['working-one', 'idle-one'])
  assert.deepEqual(liveSessions(60_000, path.join(root, 'missing')), [])
})
