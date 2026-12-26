# Office tab: notes for the next change

Read first: `docs/office-tab-design.md`, `office/sources.js`, `office/model.js`, `media/office.js`, `media/office.css`.
`git status` shows everything since 0.6.1 as uncommitted.

## Measured on this computer, 26 Dec 2026
- Commands of agents, all 1,088 records, 40,126 calls: 310 took over 5 min, 77 over 10, 37 over 12, 9 over 20, none over 30
  (longest 28.8, with a limit of 5 set). That is from call to answer: 31 of the 33 checked that overran their own limit ran
  beside other calls. An earlier count of one repository had said 5.1 at most: too few to set a limit by.
- A tab's transcript records how a background agent ended: a `user` record with `<task-notification>`, `<task-id>` (the
  agent's id) and `<status>`. Seen for 42 agents: 40 `completed`, 2 `failed`. A status for an agent stopped by hand was not seen.
- One repository has 15 agents of its own since 26 Dec 2026. Before that its 152 helpers by job label (a rough word match): 82 review or check,
  52 build, 8 fix, 3 expert, 7 other.
- Gemini: conversations are SQLite files, `~/.gemini/antigravity*/conversations/*.db`. Tables not looked at. Newest write in the
  IDE's folder: 29 Oct 2026; in the standalone app's: 25 Dec 2026.

## Decided and done
- 0.8.0 (26 Dec 2026): dead agents turn red sooner; a warning when the files change shape; the detailed drawing; the big meeting
  room with huddles; HR and salaries.
- 0.9.0 (26 Dec 2026): phones, HR's room, a drinking arm (its angles come from the two arm lengths; `coffee` checks that nothing is spilt), the look back after a set of jobs, and one question to Claude about its gaps.
  Agents rarely talk to each other: 27 messages in 1,090 records, against 293 from a CEO. So most numbered lines are HR's.
  Jobs given together start within 1 s of each other; then nothing until 20 s. The creation time of a record is wrong for a quarter of them:
  use the first time stamp inside.
- 0.9.1 (26 Dec 2026): one CEO for all open tabs of a repository; the steam fades while someone drinks. Installed in both of the owner's editors.
- The owner, 26 Dec 2026: no Gemini, Claude Code only, in VS Code and Antigravity IDE. No full 3D: a finer picture.

## How to check
- `node --test format.test.js office/*.test.js plan/*.test.js robot/*.test.js` (all pass at 0.9.1)
- `node tools/office-look.js <this folder> <empty folder> [calls|back|coffee|huddle|real]`: pictures, and a check of who walks, talks and is happy. Run the five
  scenes side by side (under a minute). On the graphics card (`GPU=1`) it is no faster, and four at once hung. The unit tests cannot see a page error. A motion check needs the
  moment in the middle: an end-state check passed while figures jumped.
- `node tools/office-ide.js <empty folder> <vsix>`: installs into throwaway profiles of both editors and opens the tab.
  Forward slashes in every path. `vsce package` took 40 to over 60 s here: never hide its output.
- Never reload or restart the owner's editors: it ends running Claude tabs.

## Next: the manager in the office, and faster updates (asked by the owner, 26 Dec 2026)
The owner: "let them use a bit of tokens to be real time and create a global agent who manages the entire space". This lifts the
old "no tokens" goal for the manager only. Drawing the office stays free.

**Done:** `~/.claude/agents/office-manager.md` (global, model haiku; its text is the only copy of its rules) and `tools/office-state.js`
(the facts it judges by). Not done: anything in the Office tab.

**Measured:** `claude -p --model haiku --tools "" --system-prompt <the agent file without its frontmatter> --strict-mcp-config
--setting-sources "" --disable-slash-commands --no-session-persistence --output-format json`, the state on stdin: 1,350 to 1,720 tokens in,
210 to 520 out, 2 to 3 s, about $0.0005 at list price. With an empty rule text it rambles: fail if the text is empty. Started as a
full agent (`claude --agent office-manager`) the same question took 33,000 tokens in. On planted problems it was right 3 times of 3.
While it runs, the call has a file in `~/.claude/sessions` like any tab: give it a working folder of its own and leave that folder out.

**To build (0.10.0)** (0.9.0 became the phones and the huddle, same day; its `askClaude` in `office/huddle.js` is the way to call Claude,
and its files the way to count calls over all windows)
1. **Real time, free:** `fs.watch` on `~/.claude/sessions` and the projects folder (see `plan/monitor.js`) triggers a look, at most
   4 a second; the 2 s look stays as the fallback. Tokens cannot make this faster: a model call takes seconds.
2. **The manager's figure** in the office of whichever repository is shown, with a place of its own and a speech bubble for what
   it last said and when. In no count. Its dot is green while a call runs.
3. **When it speaks:** something changed that matters (a tab waits, an agent failed, one silent for 10 minutes, two agents
   started), at most once in 5 minutes and 60 times a day over all windows, only while the tab is visible, never two calls at once.
   A tab that waits and an agent that is silent are known without a model: show those at once, for free.
4. **Settings:** on or off, and the daily limit. The page shows the calls and tokens used today.
5. **Security:** `claude` is started with an argument list, never through a shell; the state goes in on stdin; the answer is shown as
   text, cut at 300 characters. No tools, so nothing in a job title can make it act.
6. **It gives no orders.** The owner wants repositories kept apart (26 Dec 2026): it reports to the owner only. Orders across
   repositories would need the owner's explicit word.
- `office-state.js` moves from `tools/` to `office/`, because `tools/` is not packaged; change the path in the agent file with it.
