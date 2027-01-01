# Office tab: design (26 Dec 2026)

**Why.** See at a glance which agents of a repository are working, which are idle and which tab needs you,
drawn as an office you can watch. The owner sketched the floor plan and left the rest open.

**Goals.** Live, works in VS Code and Antigravity IDE. Drawing it uses no tokens (files only, no hook). Two exceptions, asked for by the
owner on 26 Dec 2026: one short question to Claude after a set of jobs (0.9.0, "add judgement to it, but controlled token usage"), and the manager's (0.10.0, below).
**Not goals.** Controlling agents, showing prompts or message text, agents of other tools (Gemini, Codex).
**Would make it a failure.** A figure shown working when its agent is dead, or idle during a long command.

## Approaches
1. **A tab in this extension (chosen).** The session reader, page policy and tab lifecycle exist and are tested.
2. A separate extension: the same reader twice, two things to update.
3. Hooks that push events: instant, but every repository's settings change and every tool call pays for it.

## The floor
| Place | Who |
|---|---|
| CEO office | one CEO for all open Claude tabs of the repository (owner, 26 Dec 2026: "I do not want more than one ceo at a time even if more than 1 tab is open"); raised hand and amber "!" when any of them waits for you, green dot when any works. The tabs are in its tooltip, those that wait also at the top of the page |
| Cafeteria | up to four of those who wait for the others (0.17.0; before that, of all who were idle), by a turn that goes round the whole team with the clock; for show, no data behind it. Whoever goes walks to the machine, waits in line, has a cup made (2.6 s) and takes it to their place (owner, 26 Dec 2026). Nobody shows a name on the way there or back (0.13.0): names lay over each other for up to 2.2 s, and the desk keeps the name |
| Corridor | the office manager at its right end, seated behind a reception counter, with a speech bubble; in no count |
| Meeting room | huddles only. The biggest room, a chair for everyone (owner, 26 Dec 2026); it grows for helpers and never shrinks, or everything below would jump. A huddle is: two or more jobs of one tab given within 2 s of each other, two or more reports within 2 s, or the look back on a set of jobs. The CEO joins, unless the tab that gave the jobs waits for the user |
| HR | a room in the corner at the bottom right, against two walls, in the place of the last desks (owner, 26 Dec 2026: "no one has to walk out for salary"; "attach it to a wall, so that there is more space for other agents"). Two people side by side since 0.15.0: salaries and skills. After its report, or after the look back, an agent is called by salaries for 7 s, is paid and shows two seconds of joy, once per finished job; only those being paid are happy. Four are on the line at once; the others wait at their desk; a failed or stopped one is not paid. For show: neither of the two is an agent or in any count |
| Work stations | the repository's own agents (`.claude/agents/**/*.md`) at their own desks, while they are in (see "Who is in"); a desk is kept for whoever is away, and helpers take the lowest free one |
| Gate | everyone comes in and leaves here; until 0.16.1 only helpers (not in `.claude/agents`) did |

Everyone wears a **dot**: green while actively working, red otherwise (owner, 26 Dec 2026, after seeing the first pictures, in
which every idle agent stood in the cafeteria and the shirt carried the state).

**Who is in** (0.17.0; owner, 2 Jan 2027: "I do not want all the agents to be available in workstations at a time. only the agents who are working or are waiting for turn others can leave or come
when meetings or work is getting started"). An agent of the repository has a figure while it is at work, hands back its report, waits for its pay or gets it, is in a meeting, or *waits for its turn*.
- Claude Code records no agent that was chosen and has not begun, so "its turn" is read from what is recorded: its own job is done, and another one given in the same moment (2 s) is still at work, or
  ended less than ten seconds ago. Then comes the look back, and it leaves. Only for jobs given together: a tab that keeps one agent busy all day would otherwise hold everybody in.
- A stopped or failed one does not wait. It comes back in for the look back, as helpers do.
- Measured over 9 days in three repositories with 15 or 16 agents: until 0.16.1 14 or more were always drawn. By this rule the median is 1 to 3, and 90% of the time at most 2 to 5. One job in five leaves someone waiting: 7%, 29%
  and 37% of the jobs ended before the rest of their set, for 16 minutes to 3 hours (medians). Letting people stay for 5 to 30 minutes after a job would hardly ever spare a walk: while others were at work, 4 to 13% were called
  again within 5 minutes.
- The floor is laid out for the whole team, so that nothing moves when someone comes or goes: desks, plates, folders, chairs in the meeting room.
- On the way in and out nobody shows a name, as on the way to the coffee: five who come at once would cover each other's. In the first picture after the tab is opened or shown again everyone stands where they belong.
- The CEO's room is empty when no tab is open. The manager and HR's two are not agents and stay.

**The size of the tab** (0.17.0; owner: "zoom in zoom out option in the app ... without zooming in or out other tabs"). CSS `zoom` on `#sheet`, everything below the top row; the floor is laid out again for the width that is
left, so at 150% there are fewer desks in a row and nothing has to be scrolled sideways until the floor's least width (560) no longer fits. The buttons stay as large as they were and in their place. The page sends the level, a
whole number from 50 to 200, and the panel keeps it in the editor's storage (`globalState`), because the page is thrown away whenever the tab is hidden.
- It is written once the wheel has rested for a second. The editor sends every value it was given back to the extension, where it replaces all that is held, newer values too: in VS Code 150% became 125% again. Until then the
  panel knows it by itself.
- Antigravity (Chrome 142) has the newer rules for zoom switched off: `getBoundingClientRect()` tells what lies in the sheet in the sheet's own pixels there, and in the screen's in VS Code. `clientWidth`, `offsetWidth` and the
  matrix of a walking figure are the sheet's own in both. So nothing in the sheet is compared with the mouse or the window: that is measured at `main` and `.top`, outside it. The scene `zoom` plays under both rules.
- Ctrl and the wheel: the editors do nothing with it over a
tab like this one (looked up in both and tried). Their own Ctrl + and − still zoom the whole window: taking those keys is the owner's choice, not asked for.

A **cloud** over a figure marks a recorded exchange only: job given, report handed back, message sent (tab to agent, agent to
tab, agent to agent). It stays about 10 seconds.

**Phones** (owner, 26 Dec 2026). Whoever is not in the meeting room together talks by phone, from the desk. Agents that talk to each other
form one call: the same digit on each phone, a dotted line, a colour. Three or more linked by messages are one call. A call keeps its digit until it
ends. With the CEO there is no line and no digit: "CEO" stands beside the agent. The lines run through the strips
over the heads and the gaps between desks, so they cross no face, desk or name (tested for every pair of seats).

**Sets of jobs and the look back.** Jobs a tab gives out within 2 s of each other are a set, over when the last of them ends. Jobs given one by one
are looked back on together once nobody of that tab is at work. (The first rule was only "nobody at work": one repository, with one
agent busy for 7 hours, would have had no huddle all day.) Ten seconds after the end everyone who had one of them, and has no new job, meets the
CEO for 20 s; helpers that had left come in again, 12 at most.

**The question about the gaps** (`office/huddle.js`). One call of `claude -p` with Haiku, no tools, no settings, no saved session. It gets, for
12 jobs at most, the start and end of what was asked and of the report (`SubagentHandback`, which 991 of 1,039 records have), 12,000 characters
together. Measured on two real sets: 5,300 and 5,600 tokens, 3 s, the gaps right in kind and in plain words. The rules that keep it cheap:
- one file per set in `~/.claude/usage-meter/huddles/`, created with "fail if it exists": one call however many windows are open
- at most `officeHuddlesPerDay` a day (default 20; the user's own setting, a repository cannot raise it), 5 minutes between two calls
- only for a set that ended less than 15 minutes ago, only while the tab is visible; a failed call is counted and not repeated
- `robot/sources.js` leaves sessions in that folder out, or the call would count as an open tab

**The manager's seat and bubble** (0.13.0; owner, 27 Dec 2026: a smaller bubble, and "let manager also sit somewhere"). A reception counter of stone on steel with a clipboard, a pen, a
bell and the plate "Manager": no screen and no desk, so it does not look like a second CEO. `fitting()` gives the bubble the narrowest width that needs no further line, clear of the meeting
room's doorway where the words fit there in three lines. The words are measured once for each text and size.

**The manager** (`office/manager.js`, 0.10.0). It looks at all repositories with an open tab, at most once a second. Told without tokens: a tab waits, an
agent did not finish (its tab recorded a failure, or it vanished; not one that its tab or the owner stopped, or that ended with its tab), an agent
silent for 10 minutes. Claude is asked when there is something new: one of these, or an agent at work beside another in the same repository. News is a matter
of names, never of ages; what was so when the tab was opened is no news; it has to stand still for 5 s. The rules are the text of
`~/.claude/agents/office-manager.md` (a test holds the copy in `docs/` to it), the material is `office/office-state.js`. One real call, 26 Dec 2026: 1,649 tokens, 3.7 s.

**A CEO's question** (0.14.0; owner, 27 and 28 Dec 2026: a CEO asks the manager why a job is late, not the agent; "managers only answers delay"). The same agent file, one more section: `office-state.js here`
gives the state of the one repository it is started in, and the answer is three sentences at most, only what the state shows. `runs()` gives an agent at work the tool that is still open
(`inside`), so "14 min without a sign, inside Bash" can be said; without it the manager could only shrug. `runs()` leaves its own records out, for the page and for the manager: it sits at its counter already, and is in no count. The page is not part of this: the CEO's tab starts the agent
itself. Checked on 28 Dec 2026 with a planted state, five questions, twice each: right 10 times of 10 (silent, failed, long but alive, not there, and "stop it, who takes over?", which it declined).
What needs attention, on three planted problems: all three named in 9 of 10 answers with the new text, in 9 of 9 with the old one, which is too few to tell them apart; and in 5 of 5 with the new text and
the state 0.10.0 sends, which names no tool. As a real agent one question read 37,000 tokens, $0.005
at list price, and took 47 s from start to end.
It says that a job is late and where it stands. It does not know why: the reason is in the agent's own work, which it does not read.

**Instant** (`office/watch.js`). A change in `~/.claude/sessions` or `projects` starts a look after 40 ms, at most four a second, and always one after the last change.
Measured on 5 open tabs: 13 to 27 ms for a look, 14 ms for the manager's at everyone. The look every 2 s stays for what a watcher misses.

**Walking.** Up: the back. Sideways: the face turned that way. Down and standing: the front. Which way someone looks is asked of the walk itself for every picture drawn (`legAt`). Until 0.11.0 a timer turned them at each corner: on a busy computer it came late, and they walked up with the face to us. `SLOW=6` on the picture scenes shows it: six complaints for 0.10.0, none now. The turn still waits for the next picture the page draws: with `SLOW=6` and two more heavy programs beside it, one run complained twice.

**Work you can see** (0.11.0). `DOING` in `media/office.js` is one table for the words and the picture: a tool's name gives both. It is the *last* tool, not the one still open: an
agent between two tools goes on with what it did. Measured on the 215 newest records, 10,038 calls: 79% commands, 8% reading, 3% searching, 0.6% edits, 9% other. So most desks show green
text. Telling a command that reads from one that builds would mean reading the command, and the README promises that none is kept: the owner's decision. It stays with one kind of work for 42 s
(median); one change in ten comes within a second, so what appears is faded in.
The laptop is open towards whoever sits there and shows us the back of its lid, plain and with no maker's mark (owner, 29 Dec 2026), so there is a small second one that is turned to us. Without motion (a setting of the system) the things are still there.
Not shown: on the phone (both hands are taken), in the meeting room, on the way. A desk starts when its owner has sat down.

**Day and night** (0.11.0). `daylight(hour)` gives how dark it is (0 to 1) and two colours of the sky; the page asks its own clock every 20 s, because the panel sends nothing while the office
stays the same. The hours are fixed: the page does not know where the computer stands. The dark lies on the floor and on whoever is idle, not on the desks (the silver would turn grey) and
not on the signs. `inTheDark(f)` says who: nobody in the cafeteria or the meeting room, which are lit as soon as one is in them, and never a CEO who waits for you: a light goes on
over it, because that figure is what the tab is there to show. The manager has no lamp; its bubble is read, not its face. A light theme gets less of it: the scene `work` measures every name against its background and wants 4.5 to 1.
Whoever is in the dark is dimmed with a CSS filter. Processor time without a graphics card (`tools/office-cost.js`): by day as much as 0.10.0, by night a tenth to a fifth more. The frames stay at 16.7 ms by day and by night.

**The limits on the wall** (0.12.0; owner, 26 Dec 2026: "my 5-hour and weekly limits on the meeting room's wall board"). The status bar keeps what it drew last (`shown` in `extension.js`);
`wallBoard()` in `format.js` picks the 5-hour and the weekly window from it, the panel puts them into the model, and `board()` in `media/office.js` makes two bars and one sentence.
Nothing is read a second time. `limitsBoard()` fills the board in with the words, so also every 20 s: "read 3 min ago" stays true, and a limit whose reset has passed shows 0%. The board lies
over the dark of the evening, like the signs. Its bars are blue at any level: red, green and amber mean a state here. Without a reading it says so.
Near a limit (0.13.0; the owner's pick of three pictures): from 80% the time to the reset stands beside the number (`until()`, held to the status bar's words by a test), from 90% the row is
dark with white text. Both bars give up the same length for it.
Under about 600 px the picture scrolls sideways and the board is the first thing cut; the words below carry the numbers.

**Folders** (0.12.0; owner: "a folder on the desk for each job its agent finished today"). `runs()` in `office/sources.js` counts, while it walks the records it walked anyway, each job that
ended as done since this computer's midnight, by the agent's name (`doneToday`). The model gives each desk its number (`piles`) and the sum with those of agents that have no desk
(`done`). `pile(n)`: five folders at most, from the sixth on the number beside them. The pile lies in the place of the cup, plant or lamp, which is hidden while there is one. A stopped or
failed job is no folder, and neither is one of a tab that has been closed: the tooltip and the words say "in the open tabs".

**A folder for each finished job** (0.13.0; owner, 27 Dec 2026). Until 0.12.0 an agent's record was counted, so an agent woken five times was one folder, and none while it worked again.
Claude Code writes one record into the tab's transcript for every end, at that moment: `queue-operation`, `enqueue`, with the `<task-notification>` in it. Measured on the tabs of
14 days: 872 completed ends of 584 agents, none missing; in all 288 cases where an agent ended again it had worked in between; no agent's file was written more than 2 s after its last
end. The same notice comes a second time when the tab reads it, as a `user` record (66) or as an attachment (805), and a third time when it leaves the queue: only the first counts.
`parseTab()` keeps those times per agent (`jobs`). An agent that is done today without such a record is one folder.
A long tab's day does not fit into the 256 KB read from its end. `tells()` notes what it did not read as a gap, and `catchUp()` reads the gaps of the tabs shown, backwards, in pieces of
1 MB, for 40 ms a look or one piece, until a piece ends before midnight; 64 MB at most. The panel calls it after the picture is posted, so the first picture waits for nothing; while there
is more it looks again after 150 ms, and the number grows meanwhile. Checked against a full read of all 127 tab records of 14 days, each on its last day: the same in all 127. Median 1.3 MB and one look, 95% under 36 MB and
14 looks, the most 89 MB and 25 looks (a long line is read in part twice); the slowest look took 131 ms. That was while the
laptop held its clock down; at full speed the longest day took 5 looks and under a second.

**HR's two and the shelf** (0.14.0 with a head of HR, 322 px wide; owner, 28 Dec 2026, after asking what she does: "remove her", since 0.15.0). She had a green dot and nothing of her own to show. The room is 220 px wide. `layout()` tries every number of columns and takes the
fewest rows and then the widest places, with the room's places at the end of the last row counted in. Of 595 cases (8 to 24 desks, 560 to 1240 px) 82 need one row less than at 322 px, none more. Salaries sits on the left: from the right desk the line of a call would run through the shelf.
Skills shows what files prove and nothing else: `skills()` in `office/sources.js` counts `.claude/skills/*/SKILL.md` and takes the newest change (every 10 s, never opened), and `parseTab()` keeps the name and
the time of the last `Skill` call of each open tab, never what was handed to it. Either within 20 s (`NEWS` in `office/model.js`) is work. Agents loaded 70 skills in 14 days against 203 by tabs: those
show at the agent's desk. A skill typed as a slash command is not seen: the record does not tell it from `/model` and the like. The shelf is filled in with the words, like the board, so a new skill
does not redraw the floor.

**Glass walls** (0.12.0; owner: "glass walls for the three rooms"). Towards the corridor the CEO's room, the cafeteria and the meeting room have glass in a light frame, as HR's room has. Each
room's floor goes on under its wall, so the glass is seen through; the scene `work` asks at every pane whether the room's own floor lies under it and no plaster. The upper wall, with the
names, the windows and the board, is plaster as before.

**Soft shadows** (0.12.0). Two see-through shades make every shadow: `o-drop` under things and people, `o-cast` below a wall. Each starts no darker than a third and thins out towards its
rim, and the ovals are about half as high again as before. They are stops of a gradient and not a blur filter: a filter under someone who walks is worked out again with
every step. The small CSS shadows of the dot, the "!", the phone, the tag and the bubble are wider and fainter too. Processor time
(`tools/office-cost.js`, 26 Dec 2026, 14 rounds of 4.5 s against the drawing before): at work 2.3 s against 2.2 to 2.3 s (the first six rounds 2.39 against 2.22, the next eight 2.27
against 2.27), walking 1.8 s against 1.8 to 1.9 s. No difference that this tool can tell: the same drawing measured against a copy of itself is equal on average, and single rounds
differ by about 15%, so a cost under a tenth would not show. 0.12.0 as a whole against 0.11.0, 8 rounds by day: at work 2.1 s against 2.1 s, walking 1.7 s against 1.7 s; by night
2.0 s and 1.8 s. In the scenes of that tool the board has no reading and no desk has a folder, so those two are not in the number; neither moves.

## Working or not
Measured with this rule on 1,087 agent records on 26 Dec 2026: 81 had no `finished` mark; it found 6 at work and 75 dead.
How an agent ended is read from the notice Claude Code queues at that moment (0.13.0). Before, only the copy a tab reads as a message of its own was known: 43 of 584 agents. The others showed
as done by their `finished` mark, but one that failed in a busy tab stayed green until it had been silent for long enough, and one woken before its tab had read the notice showed as done.
An agent works when its tab's process is alive, it wrote something since that process started, it has not finished
(or was woken after it), its tab did not record its end, it was not interrupted, and it either wrote in the last 5 minutes
or is inside a tool call younger than 60 minutes (30 for a command: of 40,126 on this computer 37 were
answered after more than 12 minutes and the last after 28.8, waiting included, although Claude Code's limit is 10). The 6 had written within the last 3 minutes; the 75 had been silent for hours.

## Limits
- The files are Claude Code's own and undocumented; an update can change them. Agent records that cannot be read are counted and said on the page.
- An agent that vanishes unrecorded inside a command can stay green for 30 minutes, inside another tool for 60, or until its tab closes.
- At most 24 of a repository's agents get a figure (those at work first); the rest are a count.
