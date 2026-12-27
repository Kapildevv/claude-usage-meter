# Office tab: notes for the next change

Read first: `docs/office-tab-design.md`, `office/sources.js`, `office/model.js`, `media/office.js`, `media/office.css`.
0.10.0 is committed and pushed (public: github.com/Kapildevv/claude-usage-meter); later versions need the owner's word again.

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
- 0.10.0 (26 Dec 2026): the office manager, updates as files change, silver screens, people who turn, the coffee machine. Installed in both of the owner's editors.
- 0.11.0 (26 Dec 2026, not committed, not installed): work you can see, day and night, nearly white screens. The owner had asked for a silver cover for 0.10.0 and got grey
  screens with a green light: when a wish names a look, show a picture of it before calling it done.
- 0.11.0 also mends the walk: while the computer was busy, people walked up with the face to us. The owner had asked on 26 Dec 2026 that they show their back.
- The owner, 26 Dec 2026: no Gemini, Claude Code only, in VS Code and Antigravity IDE. No full 3D: a finer picture.

## How to check
- `node --test format.test.js office/*.test.js plan/*.test.js robot/*.test.js` (all pass at 0.11.0)
- `node tools/office-look.js <this folder> <empty folder> [calls|back|coffee|huddle|manager|work|real]`: pictures, and a check of who walks, talks, drinks, is happy and does what. Seven scenes, each with an
  empty folder of its own: three at a time side by side (20 s each). All at once made `calls` fail, which measures two seconds. On the graphics card (`GPU=1`) it is no faster, and four at once hung. The unit tests cannot see a page error. A motion check needs the
  moment in the middle: an end-state check passed while figures jumped.
- `node tools/office-ide.js <empty folder> <vsix>`: installs into throwaway profiles of both editors and opens the tab.
  Forward slashes in every path. `vsce package` took 40 to over 60 s here: never hide its output.
- `SLOW=6` in front of `node tools/office-look.js`: the page gets a sixth of the processor, as when other Claude tabs are building on this computer. `coffee` has to pass that way too. On 26 Dec 2026 it
  failed 4 of 7 times while another tab was building: a timer turned people late at the corners. A calm computer hid that; 0.10.0 gets six complaints with `SLOW=6`. Run it alone: beside the unit tests and the packaging it complained twice in one run, and
  `plan/monitor.test.js` (a fixed wait of 500 ms for a worker that crashes) failed once in that same minute. Each passes alone.
- `node tools/office-cost.js <this folder> <empty folder> [folder of another version] [rounds]`: processor time for seven at work and for the coffee walk, by day and by night, without a graphics card.
  26 Dec 2026, 4.5 s each, before the turn at the corners was changed: at work 0.10.0 2.6 s, 0.11.0 2.3 to 2.9 s by day and 2.8 to 3.0 s by night; walking 0.10.0 1.9 to 2.3 s, 0.11.0 2.0 to 2.4 s by day and
  2.4 to 2.8 s by night. Rounds of one scene differed by up to a quarter while another program held the computer at 85%: take several rounds and compare the ranges. Not measured with a graphics card, as the editors draw.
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

## Next: polish what is there (the owner's pick, 26 Dec 2026: "go with plan C")
Three ways were laid before the owner. A: people and screens twice the size, the three rooms a low strip that opens while in use (measured with `layout()`, 12 desks at 1000 px: the people at
their desks fill 5% of the picture, the three rooms on top 36%). B: a view from the corner. C: polish. Claude advised A; the owner chose C. A and B are not started without the owner's word.

In this order, each with its test first, and a picture shown to the owner before the next one starts. None of it uses tokens.
1. **The limits on the wall board.** The board in the meeting room (`furniture()` in `media/office.js`; two meaningless lines today) shows the 5-hour and the weekly limit as two bars with their
   numbers, from `~/.claude/usage-meter/latest.json`, which the status bar already reads: reuse that reading, add no second one. The board is 82 by 21 px and the wall 32 px high, so it grows
   sideways. The numbers stand in words below the picture and in the board's tooltip too. No red, green or amber for the bars: those three mean a state here. Without a reading the board says so.
2. **A folder for each job finished today** on the desk of the agent that did it; five at most, then the number. `runs()` in `office/sources.js` already walks every record of the open tabs:
   count there and read nothing new (to be confirmed by whoever builds it). Counts only, as the README promises. A closed tab's jobs are not counted: the tooltip says "in the open tabs". Where the
   pile lies is open: the left of a desk belongs to the small screen, the right to the cup, plant or lamp. Claude's call would be the place of that thing, once there is a folder.
3. **Glass walls** towards the corridor for the three rooms, as HR's room has them, in place of the plaster. Names and signs keep 4.5 to 1 (the scene `work` measures it).
4. **Softer shadows.** Measure before and after with `tools/office-cost.js`: what a look costs is paid all day by an open tab.

Still ideas, not part of C: a trade you can see on each desk (a spanner for a fixer, a check list for a tester); a room that folds; styles chosen in the settings.
