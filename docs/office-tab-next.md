# Office tab: notes for the next change

Read first: `docs/office-tab-design.md`, `office/sources.js`, `office/model.js`, `media/office.js`, `media/office.css`.
0.10.0 is committed and pushed (public: github.com/Kapildevv/claude-usage-meter). 0.11.0 and 0.12.0 are committed on `main` since 27 Dec 2026, each as its own commit, with the
owner's word. 0.13.0, 0.14.0 and 0.15.0 followed on 28 Dec 2026 in the same way. 0.16.0 followed on 29 Dec 2026, was installed in
both of the owner's editors and pushed with the five before it; 0.16.1 on 31 Dec 2026 in the same way. 0.17.0 was committed and installed on 2 Jan 2027, not pushed. The next push needs the owner's word again: the repository is public.

## Measured on this computer, 26 Dec 2026
- Commands of agents, all 1,088 records, 40,126 calls: 310 took over 5 min, 77 over 10, 37 over 12, 9 over 20, none over 30
  (longest 28.8, with a limit of 5 set). That is from call to answer: 31 of the 33 checked that overran their own limit ran
  beside other calls. An earlier count of one repository had said 5.1 at most: too few to set a limit by.
- A tab's transcript records how a background agent ended: a `user` record with `<task-notification>`, `<task-id>` (the
  agent's id) and `<status>`. Seen for 42 agents: 40 `completed`, 2 `failed`. A status for an agent stopped by hand was not seen.
  **Corrected on 27 Dec 2026:** that is one copy of the notice, and the rare one. Every end is a `queue-operation` record (`enqueue`) first: see the design, "A folder for each finished job".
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
- `node --test *.test.js office/*.test.js plan/*.test.js robot/*.test.js` (all pass at 0.11.0)
- `node tools/office-look.js <this folder> <empty folder> [calls|back|coffee|huddle|manager|work|zoom|real]`: pictures, and a check of who is in, walks, talks, drinks, is happy and does what, and of the size. Eight scenes, each with an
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

**The owner's answers, 27 Dec 2026 (decided, not built):**
- The board: blue stays. From 80% the time to the reset stands beside the number, as in the status bar; from 90% the row is dark with white text. No red, green or amber. The owner
  saw this beside amber and red bars and beside the board as it is, at 94% and 82%, in both themes.
- The folders count every finished job, not every agent. Measured on this computer, 14 days of tab records (126 files, 2.4 GB): 47 agents ended 73 times, 10 of them more than once, one
  six times. Of 66 ends recorded as completed, a folder per agent shows 43. The owner chose: keep every end per agent, and read today's part of each open tab's record once when the
  window opens, so the count is right after a reload too. Of those 66 ends 14 lay in the last 128 KB of the tab's record, 17 in the last 1 MB, 23 in the last 8 MB, and `tells()` reads
  the last 256 KB when a window opens: so read backwards until a time stamp before midnight, with a limit, after the first picture. Measure how many MB that is before building it.
  **These numbers were too small** (found while building step 5): they counted `user` records only. The same 14 days hold 872 finished jobs of 584 agents; a folder per agent shows 584.
- Names: nobody shows a name on the way to the coffee machine or back; the desk keeps it. Measured with a throwaway scene at 700, 960 and 1240 px: names lay over each other for up to
  2.2 s, on the walk and at the door, not in the line, where names are hidden since 0.10.0. With the names hidden on both walks no two names met.
- The pile in the place of the cup, the glass at 0.42 and 0.52, and the shadows stay as they are.
- No push yet.
- New, the same day: the manager's bubble is wider than its words and lies under the meeting room's doorway (the same in 0.10.0, which the owner's editors run). It is to be as small
  as its words need. Show a picture before and after.
- New, the same day: HR's room is to have a head of HR and two people, one for the salaries and one for skills. Not designed. The second may show only what files prove.
- New, the same day, while 0.13.0 was being built: "let manager also sit somewhere". Not designed: a seat moves the bubble too, so it is sketched with the bubble (step 2) and shown before
  it is built. The seat must not look like a second CEO, and the manager stays in no count.

- Seen on 27 Dec 2026, before it was looked into: `coffee` at HOUR=22 was not stable. Alone with `SLOW=6` it failed once and passed once ("walks up with the face to us" for three people, and
  "only 3 pictures of someone walking up"), with other programs holding the computer at 82 to 99%; by day it passed. Side by side it failed 2 of 6 night runs.

**0.13.0, step 1, done on 27 Dec 2026: why `coffee` failed at night. It was the check, not the walk; the walk is untouched. Only `coffee` was run for it: the page did not
change. The round of all seven scenes by day and at HOUR=22 is due with step 2.**
- The check read each picture before the page had turned anyone in it (its callback is older than the page's, so it runs first): where a figure is now, with the side it showed one picture
  earlier. Every corner into a way up therefore cost one picture. A guard was to leave corners out, but it went by which way the frames four before and three after moved, and while someone
  walks sideways the bob of the walk (2 px) decides that at random. It let 60 ms pass, and one picture of a slowed page takes longer. "Only 3 pictures of someone walking up" was the same
  complaint: the count stopped at a figure's first complaint.
- The hour was not shown to matter, and "every second run" was not seen again. 0.12.0 with the old check, slowed 6 times, 16 runs in turn while the computer was 88 to 98% busy: 2 of 8 failed at
  night, 0 of 8 by day, which chance alone can do; the frames took the same time by day and by night (medians 23 and 23 to 24 ms). What it follows is how slow the page is: slowed 3 times,
  0 of 3 at night; slowed 12 times, 6 of 7 by day and 1 of 4 at night (those four lost their details to a mistake in the series script, and the two were not run in turn: nothing is
  drawn from the difference). The scene's dark page is at 22:00 always, so the day run has a night page too.
- In every frame the old check complained about, the page's own thread had drawn the right side in that picture (a stamp on every turn told which side went with which frame).
- `tools/walk-check.js` judges now (11 tests in `office/walk-check.test.js`, 204 in all): a step counts only between two steps that go the same way, so both of its ends lie on one leg, and then
  no wrong side is let pass at all. How far someone got is measured against the time a picture stands for (`document.timeline.currentTime`), not against when the tool read it: slowed 12 times,
  two pictures 135 ms apart were read 13 ms apart, and 31 px looked like a jump. The proof is the same frames judged twice: of ten saved runs, the four pages slowed 12 times fail the old
  rule and pass the new one, the six of 0.10.0 slowed 6 times fail the new one, the rest pass both. Live runs after that (0.12.0 at night: slowed 6 times 0 of 5 complain, 12 times 0 of 3;
  by day 0 of 1) add little: at 2 in 8 the old check would have passed five in a row one time in four.
- `up > 20` is still a count of frames: 112 to 118 steps up were judged when slowed 6 times, 12 to 27 when slowed 12 times, where it can say "too few to judge".
- It still catches the fault it is for. 0.10.0 (`git worktree add <folder> 5dfb357`, the tool of this folder with that folder as its first argument), slowed 6 times: 1 to 4 wrong pictures a
  page; the old check complained in 3 of 4 runs (3 of 6 pages), the new one in 3 of 3 (6 of 6 pages). Not slowed, neither complains about either version.
- Still so, and not seen by this tool: on a slow computer a turn waits for the next picture the page draws (67 to 89 ms in the runs that failed). The tool reads what the page's own thread
  drew; whether the walk itself is moved between two such pictures by the browser was not looked into.
- A background run of the scenes dies with the Claude session: run series in the foreground, under ten minutes each.

**0.13.0, steps 2 to 5, done on 27 Dec 2026 (committed on 28 Dec, not pushed, never installed on its own).** How each works is in the design. 213 unit tests pass; the seven scenes by day and at HOUR=22 and
`coffee` with SLOW=6 alone pass with all five steps in place. In two rounds `calls` by day lost its first picture to the browser ("Unable to capture screenshot"); 0.12.0's page did too, 1 run
of 5, so `shot()` in `tools/office-look.js` asks once more and says so. Each picture was
sent to the owner, who asked not to be waited for ("do not stop anymore, do in one tab") and has not said anything about them yet.
- 2, the bubble and the seat: with the calm words the bubble was 244, 404 and 460 px wide on a page of 700, 960 and 1240 px, and is 119, 119 and 163 px now. The counter is Claude's call.
- 3, the board: as the owner picked it. Its tests were written together with the code, so they were not seen to fail first.
- 4, no names on the way to the coffee: the class `break`, on both walks; in the cafeteria the name shows. The new check failed for all 12 walks before the change.
- 5, folders: a real busy day of the owner's went from 46 folders to 105. The plan had been to keep the `user` records' ends; they hold 43 of 584 agents, so it was dropped.
- Between about 19:07 and 20:30 the scenes failed with timeouts, 0.12.0 as well, and a round took 10 to 12.5 minutes instead of 100 s. The processor ran at 72% of its base clock then, and at
  155 to 190% when a round took 101 s again. So the likely cause is the laptop holding its clock down (heat or power), not the page. Look at `\Processor Information(_Total)\% Processor
  Performance` before looking for a fault in a scene: under 100 is a bad time to measure.
- 0.13.0 is packed (`claude-usage-meter-0.13.0.vsix`) and passes `tools/office-ide.js` in throwaway profiles of both editors; not installed in the owner's. The first package held 69 files of
  `.remember/`, a plugin's private session notes: `.vscodeignore` named no dot folders. It leaves them all out now and the package holds the same files as 0.12.0. Read the list `vsce` prints.
- `plan/monitor.test.js` ("a worker that really crashes") waits a fixed 500 ms and failed in three runs in that time; alone it passes. Not touched.

**The owner's answers, 28 Dec 2026** ("build HR's room side by side, managers only answers delay"):
- HR's room: A, side by side. B (the head behind the two, 226 px wide, the head's desk half covered) is dropped.
- The manager answers questions about delay and hands out no work.

**0.14.0, done on 28 Dec 2026 (committed the same day, not pushed, installed in both of the owner's editors).** How it works is in the design.
- Eight desks stand 5 and 3 beside the room and not 4 and 4 as in the sketch, because the room fills the second row. Eleven stand 7 and 4, as in the sketch.
- One row more, by the width of the picture (the page is 40 px wider): at 860 px with 12, 13, 19 and 20 desks; at 960 and 1000 px with 14, 15, 22 and 23; at 1100 px with 16 and 17; at 1240 px with 18 and 19; at 700 px with 8, 9, 13, 14, 18, 19, 23
  and 24. The sketch had said 170 of 700, counting 5 to 7 desks too, which never occur (eight at least).
- `calls` once said "nobody walks for the pay": it was an agent on its way back from the coffee machine. The check leaves out whoever is in the cafeteria now.
- 220 unit tests pass; the seven scenes by day and at HOUR=22 and `coffee` with SLOW=6 by day pass. `coffee` with SLOW=6 at 22:00 had three complaints in
  one run, while other commands ran beside it (13 pictures of someone walking up are too few, 2977 ms at the machine, and "walks up with the face to us" in one picture), and passed 3 of 3 alone after that. The computer was 96 to 100% busy with other programs then and at 71 to 77% of its base clock. The code of the walk is the same as in 0.13.0.
- Packed (`claude-usage-meter-0.14.0.vsix`, the same files as 0.13.0) and opened with `tools/office-ide.js` in throwaway profiles of VS Code and Antigravity: PASS in both. The tool takes the name of one
  editor as its third argument, so both can run side by side. In Antigravity the page was read, not seen, as before.
- Found after the pictures: a manager that a CEO asks would have come in through the gate, been counted and been paid. `runs()` leaves its records out now, for the page too.
- A lead agent with a closed list of agents it may start cannot ask the manager until that list names `office-manager`. A tab without such a list can ask at once.
- A CEO's question reads about 37,000 tokens (Haiku), because a real agent loads its whole surroundings; the page's own question reads 1,500. If CEOs ask often, look for a cheaper way first.

**0.15.0, done on 28 Dec 2026 (committed the same day, not pushed, installed in both of the owner's editors; its picture was sent first).** The head of HR is gone. The owner asked what she does and whether she is
required; she only showed a green dot while one of the other two was at work. Salaries and Skills stay, in a room of 220 px instead of 322.
- One row of desks less, by the width of the picture: at 700 px with 8, 13, 18 and 23 desks; at 860 px with 12 and 19; at 960 px with 14 and 22; at 1100 px with 16; at 1240 px with 18. 82 of 595 cases, none with one more.
- If regular skill reviews ever start, a head who shows how many skill changes wait for the owner's yes would have something to do. Not before.
- 220 unit tests pass; the seven scenes by day and at HOUR=22, and `coffee` with SLOW=6 alone at both hours, pass at the first run.
- Packed (`claude-usage-meter-0.15.0.vsix`, the same files as 0.14.0) and opened with `tools/office-ide.js` in throwaway profiles of VS Code and Antigravity: PASS in both.

**0.16.0, done on 29 Dec 2026 (committed, pushed and installed in both of the owner's editors the same day).** Laptops in place of the screens on a stand, plain ("no brand", the owner).
- The lid stands on the desk and is 34 by 22 px. A blank white sheet looked like paper, so it has a grey hinge and an edge of its lower half.
- A test in `office/page.test.js` keeps makers' names and marks out of the page. Draw none again: the repository is public.
- 222 unit tests pass, and the seven scenes by day and at HOUR=22, `coffee` with SLOW=6 alone at both hours.
- `coffee` failed in 3 of 5 runs first ("walks up with the face to us", one agent, one spot). It was the check again, not the walk: a sidestep of 12 px between two ways up. `tools/walk-check.js` says
  how, and a test has it. The one unexplained complaint of 0.14.0 at night may have been the same.

**0.16.1, done on 31 Dec 2026 (committed, pushed and installed in both of the owner's editors the same day).** The owner: "I usually see webview is disposed", then "ensure that I will not get this error again".
- Closing the tab ran `dispose()`, which ran `follow()`, which asked the closed tab whether it was visible. The editor throws there, so the rest of the clean-up never ran: the watcher
  went on, `current` still named the dead tab, and the icon only gave the error until the window was reloaded. In the code since the watcher came (0.10.0 at the latest).
- The closed tab also went on asking Claude, within the daily limits: about 70 questions from 28 to 31 Dec 2026, by the editor's log, one error for each answer.
- The tests had missed it because their stand-in answered after it was closed. It throws now, as the editor does. `tools/office-ide.js` closes the tab and opens it again, and reads the editor's log.
- In each of the three tabs one getter, `visible`, asks the editor, after looking whether the tab was closed. A closing tab lets go of its icon before anything else, so a clean-up that breaks cannot
  bind the icon to a dead tab. A closed Office tab reads nothing and asks Claude nothing, whoever still calls it.
- `closed-tab.test.js` closes every tab while it reads, with timers and watchers left over and with a clean-up that breaks. A new folder with a `panel.js` fails it until it is added there, and so does a
  second place that asks `panel.visible`. Each safeguard was taken out in turn: the test noticed all ten times.
- Two older tests failed on a busy computer and do not any more: one waited 500 ms for a crash that takes up to 1.2 s to be reported, one let the time budget of a look run on the real clock.

**0.17.0, done on 2 Jan 2027 (committed and installed in both of the owner's editors the same day, not pushed).** A size for this tab alone, and only agents with something to do are in. What was decided, and the numbers
behind it, stand in the design: "Who is in" and "The size of the tab".
- `buildOffice()` gives a figure only to who is in; `away` tells each empty desk whose it is. The floor is still laid out for the whole team.
- The scenes that need people who are not at work give them a job of a set that is still going (`WAIT` in `tools/office-look.js`). A check that finds nobody to look at must fail, not pass.
- `tools/office-ide.js` found what no other check did: the size that was lost in VS Code and the other zoom rules in Antigravity. It turns a real wheel, looks whether the editor itself changed, and takes the welcome screen of a new
  Antigravity profile away first: it covers the window, and a click or a turn of the wheel never got to the tab.
- The test of the call lines took 95 s on a busy computer, nearly all of it for error texts nobody saw. 0.1 s now, with the same checks.
- 241 unit tests pass, and twelve rules broken one at a time were all noticed. The eight scenes by day and at HOUR=22, `coffee` with SLOW=6 alone at both hours, and both editors pass.
- Open: Ctrl and + or − still zoom the whole window while this tab is in front. They could be this tab's while it is; the owner has not been asked for a yes.

1. **The limits on the wall board.** The board in the meeting room (`furniture()` in `media/office.js`; two meaningless lines today) shows the 5-hour and the weekly limit as two bars with their
   numbers, from `~/.claude/usage-meter/latest.json`, which the status bar already reads: reuse that reading, add no second one. The board is 82 by 21 px and the wall 32 px high, so it grows
   sideways. The numbers stand in words below the picture and in the board's tooltip too. No red, green or amber for the bars: those three mean a state here. Without a reading the board says so.
2. **A folder for each job finished today** on the desk of the agent that did it; five at most, then the number. `runs()` in `office/sources.js` already walks every record of the open tabs:
   count there and read nothing new (to be confirmed by whoever builds it). Counts only, as the README promises. A closed tab's jobs are not counted: the tooltip says "in the open tabs". Where the
   pile lies is open: the left of a desk belongs to the small screen, the right to the cup, plant or lamp. Claude's call would be the place of that thing, once there is a folder.
3. **Glass walls** towards the corridor for the three rooms, as HR's room has them, in place of the plaster. Names and signs keep 4.5 to 1 (the scene `work` measures it).
4. **Softer shadows.** Measure before and after with `tools/office-cost.js`: what a look costs is paid all day by an open tab.

Still ideas, not part of C: a trade you can see on each desk (a spanner for a fixer, a check list for a tester); a room that folds; styles chosen in the settings.
