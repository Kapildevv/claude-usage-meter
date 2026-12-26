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
- `node --test format.test.js office/*.test.js plan/*.test.js robot/*.test.js` (all pass at 0.10.0)
- `node tools/office-look.js <this folder> <empty folder> [calls|back|coffee|huddle|manager|real]`: pictures, and a check of who walks, talks, drinks and is happy. Six scenes, each with an
  empty folder of its own: three at a time side by side (20 s each). All six at once made `calls` fail, which measures two seconds. On the graphics card (`GPU=1`) it is no faster, and four at once hung. The unit tests cannot see a page error. A motion check needs the
  moment in the middle: an end-state check passed while figures jumped.
- `node tools/office-ide.js <empty folder> <vsix>`: installs into throwaway profiles of both editors and opens the tab.
  Forward slashes in every path. `vsce package` took 40 to over 60 s here: never hide its output.
- Never reload or restart the owner's editors: it ends running Claude tabs.

## The manager in the office, and faster updates (asked by the owner, 26 Dec 2026)
The owner: "let them use a bit of tokens to be real time and create a global agent who manages the entire space". This lifts the
old "no tokens" goal for the manager only. Drawing the office stays free.

**Measured:** `claude -p --model haiku --tools "" --system-prompt <the agent file without its frontmatter> --strict-mcp-config
--setting-sources "" --disable-slash-commands --no-session-persistence --output-format json`, the state on stdin: 1,350 to 1,720 tokens in,
210 to 520 out, 2 to 3 s, about $0.0005 at list price. With an empty rule text it rambles: fail if the text is empty. Started as a
full agent (`claude --agent office-manager`) the same question took 33,000 tokens in. On planted problems it was right 3 times of 3.
While it runs, the call has a file in `~/.claude/sessions` like any tab: give it a working folder of its own and leave that folder out.

**Built in 0.10.0 (26 Dec 2026)**, with silver screens, people who turn and the coffee machine, asked for by the owner the same day. How it works is in the design.
The manager gives no orders. The owner wants repositories kept apart (26 Dec 2026): it reports to the owner only. Orders across repositories would need the owner's explicit word.

**Decided while building it (26 Dec 2026)**
- One light look at all open repositories (`reader.everyone()`), for the manager alone and at most once a second. It leaves the count of unreadable
  records alone: `snapshot()` prunes that to the repository it has just read.
- A call is about keys (`waits:<tab>`, `silent:<run>`, `lost:<run>`, `work:<run>` where two or more are at work), never about ages. The first look of a window is the
  start, not news. News has to stand still for 5 s, so jobs given together make one call and a question answered at once makes none.
- One file per five minutes, made with "fail if it exists", holds the call, its answer and its keys: other windows know what was covered.
- The design let a failed agent start a call, but neither the state nor the rules spoke of one: the answer would have been "All calm". Both do now.
- The bubble shows the last word only while everything it was about still holds. Otherwise it shows what is known without Claude.
- Claude Code seems to write its session files in place: one that cannot be read keeps its last good reading, or the CEO would leave the picture for a moment.

## Ideas for the looks, none of them with tokens (26 Dec 2026, not decided)
1. **Work you can see.** The desk shows what the agent does: typing for an edit, a book for reading, a lens for a search, green text on the screen for a command. The tool's name is
   already in the model, so it is information and not only decoration.
2. **Day and night.** The light in the windows and rooms follows the clock of the computer; in the evening the desk lamps of those at work are on.
3. **A day's work on the desk.** A folder for each finished job.
4. **The plan on the wall.** The board in the meeting room shows the 5-hour and weekly limit, from `latest.json`.
