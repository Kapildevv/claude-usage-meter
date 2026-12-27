# Office tab: notes for the next change

Read first: `docs/office-tab-design.md`, `office/sources.js`, `office/model.js`, `media/office.js`, `media/office.css`.
0.10.0 is committed and pushed (public: github.com/Kapildevv/claude-usage-meter). 0.11.0 and 0.12.0 are committed on `main` since 27 Dec 2026, each as its own commit, with the
owner's word; they are not pushed and not installed. A push needs the owner's word again: the repository is public.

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
- 0.11.0 (26 Dec 2026, committed 27 Dec 2026, not pushed, not installed): work you can see, day and night, nearly white screens. The owner had asked for a silver cover for 0.10.0 and got grey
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

**State, 27 Dec 2026 (0.12.0: built on 26 Dec, committed on 27 Dec after 0.11.0, not pushed, not installed):**
- 1 is built and its picture was shown. 190 tests; the seven scenes pass by day and at HOUR=22, `coffee` with SLOW=6 alone. Not seen in the owner's editors.
  The board is 132 px wide and lies over the dark of the evening, like the signs. It shows what the status bar drew last (`shown` in `extension.js`): nothing is read for it.
  Its bars are blue at any level, so it does not warn near a limit: only the number does. Under about 600 px the picture scrolls sideways and the board is the first thing cut; the words below carry the numbers.
- 2 is built and its picture was shown. 193 tests; the seven scenes by day and at HOUR=22, `coffee` with SLOW=6 alone. Not seen in the owner's editors.
  Confirmed: `runs()` in `office/sources.js` counts while it walks the records it walked before (`doneToday`, since this computer's midnight, a finished job only); nothing new is opened.
  The pile lies in the place of the cup, plant or lamp: Claude's call, as written above; the owner has not said. A folder is small (17 by 3 px): one alone is hard to tell from a book. Helpers and
  agents without a desk of their own are counted in the words below the picture only ("other agents").
- 3 is built and its picture was shown. 193 tests; the seven scenes by day and at HOUR=22, `coffee` with SLOW=6 alone. Not seen in the owner's editors.
  The floor of each of the three rooms goes on under its wall (20 px), and the wall is a pane (`.pane`, the glass of HR's room at 0.42, in a light theme 0.52) in a light frame, a post
  every 62 px or so. The wooden door posts stayed. The scene `work` asks at every pane: is it the room's own floor that lies under it, and no plaster. The names of the rooms stand on
  the upper wall, which is plaster as before, so their contrast did not change (faintest name 4.9 to 1, as before).
- 4 is built and its picture was shown. 193 tests; the seven scenes by day and at HOUR=22, `coffee` with SLOW=6 alone. Not seen in the owner's editors.
  Two shades make every drawn shadow (`o-drop` under things and people, `o-cast` below a wall): each now starts at a third or less and thins out towards its rim, and the ovals are about half
  as high again. The small CSS shadows of the dot, the "!", the phone, the tag and the bubble are wider and fainter. No blur filter. The change is small to the eye: the dark line under a desk
  became a wider, fainter pool. Cost (`tools/office-cost.js`, 14 rounds against a copy of `media/` from before the step): at work 2.3 s against 2.2 to 2.3 s (six rounds 2.39 against 2.22, then eight 2.27 against 2.27), walking 1.8 s against 1.8 to 1.9 s of
  processor time in 4.5 s. The same drawing against a copy of itself is equal on average too, and single rounds differ by about 15%, so a cost under a tenth would not show.
  0.12.0 as a whole against 0.11.0 (8 rounds by day): at work 2.13 s against 2.06 s, walking 1.65 s against 1.69 s. The other folder needs all of `media/`, as `git worktree add <folder>
  <commit>` gives it: a first run against a folder that lacked `plan.css` was thrown away. The tool's scenes have no reading and no folders.
- Seen while looking at the pictures, older than 0.12.0 and not mended: two people who wait in line at the coffee machine stand so close that their names lie over each other.
- `tools/office-ide.js` reads the board, the panes and the piles too, and its throwaway profile sets both daily numbers of questions to Claude to 0, so a look spends no tokens.
- 0.12.0 is packed (`claude-usage-meter-0.12.0.vsix`) and was opened with `tools/office-ide.js` in throwaway profiles of VS Code and Antigravity: PASS in both. The board showed the
  same numbers as the status bar of that window (5h 41%, 7d 2%), six panes, a pile on every desk, and "Claude is not asked". In VS Code the picture was looked at; in Antigravity a
  welcome sheet covers a new profile's window, so there the page was read and not seen. It is not installed in the owner's editors.
  With the owner's real office on the page both read "Finished today, in the open tabs: 25 jobs", piles of 2 and 1 on two desks, and no cup, plant or lamp left on a desk with a pile.
  Only the dark theme at night was opened in a real editor.
- A limit of the folders, found with the owner's real office: a record counts, not each piece of work on it. An agent that is woken with more work is no folder while it works again and one
  folder afterwards. To count each piece, the tab's record of every end would have to be kept per agent (`tells()` keeps the last one). Not built; the owner has not been asked.
- The owner has not yet said anything about the four pictures. Claude's calls that stand until the owner says otherwise: the pile in the place of the cup, blue bars at any level, glass at
  0.42 (0.52 in a light theme), shadows as soft as they are now.
1. **The limits on the wall board.** The board in the meeting room (`furniture()` in `media/office.js`; two meaningless lines today) shows the 5-hour and the weekly limit as two bars with their
   numbers, from `~/.claude/usage-meter/latest.json`, which the status bar already reads: reuse that reading, add no second one. The board is 82 by 21 px and the wall 32 px high, so it grows
   sideways. The numbers stand in words below the picture and in the board's tooltip too. No red, green or amber for the bars: those three mean a state here. Without a reading the board says so.
2. **A folder for each job finished today** on the desk of the agent that did it; five at most, then the number. `runs()` in `office/sources.js` already walks every record of the open tabs:
   count there and read nothing new (to be confirmed by whoever builds it). Counts only, as the README promises. A closed tab's jobs are not counted: the tooltip says "in the open tabs". Where the
   pile lies is open: the left of a desk belongs to the small screen, the right to the cup, plant or lamp. Claude's call would be the place of that thing, once there is a folder.
3. **Glass walls** towards the corridor for the three rooms, as HR's room has them, in place of the plaster. Names and signs keep 4.5 to 1 (the scene `work` measures it).
4. **Softer shadows.** Measure before and after with `tools/office-cost.js`: what a look costs is paid all day by an open tab.

Still ideas, not part of C: a trade you can see on each desk (a spanner for a fixer, a check list for a tester); a room that folds; styles chosen in the settings.
