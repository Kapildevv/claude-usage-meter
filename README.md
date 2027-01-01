# Claude Usage Meter

See how much of your Claude plan you have left, and what each Claude Code session is spending it on,
without leaving the editor. Works in VS Code and in editors built on it, such as Antigravity IDE.

It works in three levels, each with more detail than the one before:

| Where | What you see | When to look |
|---|---|---|
| **Status bar** | `5h 12% · 7d 36%` | at a glance, all day |
| **Hover** | every limit with a bar, its reset time and countdown; context and cost | when a number looks high |
| **Plan tab** (click the item) | limits, key figures, then prompts, steps, plugins and agents | when you want to know *why* |

## Status bar

**Usage item:** `5h 12% · 7d 36%`

- **5h** is the 5-hour limit and **7d** is the weekly limit on your Claude plan.
- Once a limit reaches **80%**, a countdown to its reset appears beside it: `5h 84% ↻1h20m`.
- A model's own weekly limit (for example Fable) appears only once it reaches **50%** or is your highest limit.
- The colour tells you how close you are:

  | Used | Look |
  |---|---|
  | under 70% | normal |
  | 70–89% | amber text |
  | 90–99% | warning background |
  | 100% | error background |

**Step item:** this second item appears while Claude works.

- A spinner means Claude is working; a tick means it is waiting for you.
- `3/7` is your place in the plan (only with a checklist, see `/track` below).
- `2 agents` is how many sub-agents are running.
- Hover it for the step's text and the agents' names.

## Hover

The hover on the usage item is a table with one row per limit:

- a bar that turns from blue to amber to red as you use more
- how much is used
- the reset time and the countdown to it

Under the table: how full the context is, the session's cost at API prices, and how fresh the figures are.

## Plan tab

Click either status bar item, or run **Claude: Show Plan Progress**.

- **Limits:** each limit as a gauge with its reset time, and how much of the 5-hour limit this session used.
- **Key figures:** new tokens (with how much was re-read from cache), cost, context size and request count.
  Hover a tile for the full breakdown.
- **Prompts:** what you asked in this session. Each prompt shows the tokens it took, the skills it
  used and the agents it started.
- **Steps:** the 5 newest steps. Older ones fold into *Show N earlier steps*.
  - With a checklist, you see the 5 steps around the one being worked on.
  - Without one, each step is one of Claude's short progress notes.
  - Type `/track <task>` in Claude Code to have Claude keep a ticked checklist in `.claude/plan.md`.
- **Plugins:** which loaded plugins, skills and MCP servers were never used, and how many tokens their
  listings cost on every request. Click a row for its items. **Copy /route** copies the command that
  turns the plugin off; the tab never changes your settings itself.
- **Agents** (only when a session started sub-agents): a timeline that flags more than 3 agents running
  at once, and each agent's prompt and final report when you click its row.
- **Session picker:** follows the newest session, or shows any session of this workspace.
  - **Live now** lists sessions active in the last 15 minutes in any project.
  - **Export** saves the view as a markdown report.

*How these numbers are counted*, at the bottom of the tab, explains each figure.

## Robot tab

Click the Robot status bar item (`2/10`), or run **Claude: Show Robot Dashboard**. Where the Plan tab explains
one session, the Robot tab shows every Claude Code tab open on this computer, in any project and any editor window.

- **Status bar item:** `2/10` is tabs working of tabs open. A bell and a count appear when Claude Code marks a tab
  as waiting or a tab is almost full: `2/10 🔔 1`. The bell never counts repositories: those are read only while
  the tab is open.
- **Needs you:** what wants a decision, most serious first (● act now, ▲ worth a look), at most 5.
  - a tab Claude Code marks as waiting, with the reason when Claude Code gives a known one: `Waiting (permission
    prompt)` or `Waiting (question)`; otherwise just `Waiting`
  - more than 500 files staged in a repository (act now when it is on `main` or `master`)
  - a tab at 500k tokens or more
  - a folder git cannot read
- **Four numbers:** tabs working of tabs open, tabs waiting, the fullest tab, uncommitted files.
- **Tabs:** one gauge per tab of how full its context is. The gauge is full at 500k tokens, where it is time
  to hand over to a new tab, and turns amber from 300k. Waiting tabs come first, then working, then fullest.
- **Uncommitted files:** per repository with an open tab, how many files changed and what share is staged.

The Robot tab only reads. It cannot stage, commit, run a command, or focus, message or close a tab.

## Office tab

Click the building icon in the status bar, or run **Claude: Show Agent Office**. It draws the agents of the repository you
have open as an office, and keeps it live:

| Place | Who is there |
|---|---|
| **CEO** | one CEO for all open Claude Code tabs of this repository, however many; a raised hand and an amber **!** while any of them waits for you, a green dot while any of them works. Hover it for the tabs |
| **Cafeteria** | some of those who wait for the others, having a coffee; who goes changes every minute and is only for show |
| **Meeting room** | a huddle: several agents given jobs at once, or handing back their reports at once, and the team looking back when a set of jobs is over. The CEO joins them. There is a chair for everyone |
| **HR** | two people in the corner, neither of them an agent and neither in any count. **Salaries** calls each agent after a finished job and pays it, which makes it happy for two seconds; only for show. **Skills** keeps the shelf on the wall |
| **Work stations** | the repository's own agents (`.claude/agents`), each at its own desk while it has something to do, and helpers at work |
| **Gate** | everyone comes in and leaves here |
| **Corridor** | the office manager at a reception counter, who watches every repository with an open tab, not only this one, and is in no count |

- **Who is in.** An agent comes in when it gets a job or a meeting starts, and leaves once it has handed back its report and been paid. If others were given a job in the same moment and are
  still at it, it waits for them, and they look back on the jobs together. An agent whose job was given alone does not wait. Everyone else is away: the desk keeps its name and its folders, and hovering it tells
  the last job. The top row counts who works, who waits their turn, who is in the meeting and who is away.
- **Size.** **−** and **+** at the top make this tab smaller or larger, from 50% to 200%, and leave the editor and every other tab as they are. So does the mouse wheel while you hold Ctrl.
  Click the number to go back to 100%. The size is kept for the next time.
- **The dot** on every figure: green while it is actively working, red when it is not.
- **What someone is doing** can be seen at the desk. It is the last tool the agent used, by its name; Claude Code records no more than that until the next one.

  | You see | The agent |
  |---|---|
  | green text on the small screen | runs or watches a command |
  | a page that fills up on the small screen | edits or writes a file |
  | a book | reads a file, a web page or a skill |
  | a magnifying glass | searches files, tools or the web |
  | a hand at the chin | has a job, and has not used a tool yet |
  | none of these, hands on the keyboard | uses any other tool |

  Many agents read and write files with commands, and then you see green text.
- **Day and night** follow the computer's clock, with the same hours all year. In the evening the light is on over whoever is at work or waits for you.
- **Your limits** hang on the board in the meeting room: the 5-hour and the weekly limit as two bars with their numbers, the same reading the status bar
  shows. Below the picture the same stands in words, with when it was read and when each limit resets. The bars are blue at any level. From 80% the
  time to the reset stands beside the number, and from 90% the row is dark with white text. Before the first reading the board says so.
- **Folders on a desk** are the jobs its agent finished today, since midnight on this computer, in the tabs that are still open: one folder each up to
  five, from the sixth on a number. Below the picture stands the sum, with the jobs of agents that have no desk of their own. An agent that is given more work after
  a job gets a folder for each time it finishes, and keeps them while it works again. In a long tab the number can grow for a few seconds after you open the
  Office tab, while today's earlier part of the record is read.
- **The shelf in HR's room** has a book for each skill in the repository's `.claude/skills`, twelve at most, and the number beside them. **Skills** is at work for 20 seconds when
  one of them is added or changed, or when an open tab loads a skill. An agent that loads one shows it at its own desk, as a book.
- **Going for a coffee** nobody carries a name; the desk keeps it.
- **Phones.** Everyone has one, so nobody leaves the desk for a talk between two. A cloud over a figure means it is talking.
  - On the phone with the CEO: **CEO** stands beside the agent.
  - Two or more others on one call: the same **number** on each phone, and a dotted line between them.
  - A call is only drawn for a job, a report or a message Claude Code recorded in the last 10 seconds. HR's calls are for show.
- **The manager's bubble** says what needs your attention, in every repository: a tab that waits for you, an agent that did not finish, one that
  has given no sign of life for 10 minutes. These are told at once and cost nothing. When something new happens, Claude is asked what matters
  most and whether two agents are on the same job. The same stands below the picture, with the last answer and what it cost. The manager gives no orders.
- **Why is a job late?** The tab that leads a repository can ask the agent `office-manager` instead of interrupting the late one. It answers from the same files: when the job
  started, the last sign of life, the tool the agent is inside, whether it did not finish. It says nothing about causes the files do not show, and it hands out no work. A lead agent whose
  `tools` line lists the agents it may start has to name `office-manager` there. The page does not show that question: the manager is in no count.
- **The last huddle.** A set of jobs is two or more jobs a tab gave out at the same time. (Jobs given one by one count as
  a set once nobody of that tab is at work.) When the last one ends, everyone who had one meets the CEO, and below the picture stands which jobs did not finish and what gaps Claude sees in the reports.
- Hover a figure for its job, what it is doing and for how long. The same is in words below the picture.
- Pick another repository at the top. Every repository with an open Claude Code tab is on the list, worktrees included.
- **Tokens.** Drawing the office uses none: it reads files, as soon as they change and every 2 seconds, and only while the tab is visible.
  Two things ask Claude (Haiku), each at most once in five minutes over all windows together, and only while the Office tab is visible:

  | Question | Tokens | At most | Setting (0 switches it off) |
  |---|---|---|---|
  | The gaps after a set of jobs | about 6,000 | 20 a day | `claudeUsageMeter.officeHuddlesPerDay` |
  | The manager: what needs attention | about 2,000 | 60 a day | `claudeUsageMeter.officeManagerPerDay` |

  Claude reads the jobs and the reports, or for the manager only names, job titles, tool names and times, not the work itself. So it can be wrong.
  A question about a late job is asked by your own tab, outside these limits. It starts an ordinary agent (Haiku), and the one that was measured read about 37,000 tokens.
- The manager's rules are the text of the agent file `~/.claude/agents/office-manager.md`; without it Claude is not asked. A copy is in
  `docs/office-manager.md` of the source.

It shows Claude Code agents only, in VS Code and in Antigravity IDE. An agent that vanishes in the middle of a command can stay
green for up to 30 minutes, one that vanishes while waiting for something else for up to an hour; closing its tab ends both.
Of a very large team, 24 agents are drawn and the rest are counted. If Claude Code changes how it keeps its records, the tab
says that the picture may be wrong.

## Notices

When agents finish or fail, a checklist step is ticked, or Claude finishes a turn, the extension tells you
in **one line per update**: `3 agents finished · 2 steps done (4/7) · Claude finished`.

By default this is a status bar message that the next one replaces, so nothing pops up and nothing
stacks. Change it with `claudeUsageMeter.notify.style`.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `claudeUsageMeter.stepItem` | `true` | Shows the step item while Claude works. |
| `claudeUsageMeter.robotItem` | `true` | Shows the Robot item: tabs working of tabs open. |
| `claudeUsageMeter.officeItem` | `true` | Shows the Office icon. |
| `claudeUsageMeter.officeHuddlesPerDay` | `20` | How many sets of jobs a day Claude is asked about, at most (0 to 100). `0` switches it off. |
| `claudeUsageMeter.officeManager` | `true` | Shows the office manager. |
| `claudeUsageMeter.officeManagerPerDay` | `60` | How many times a day the manager may ask Claude, at most (0 to 200). With `0` it still tells what is known without. |
| `claudeUsageMeter.notify.style` | `statusBar` | How notices appear:<br>• `statusBar`: one line, replaced by the next<br>• `popup`: one popup at a time, the rest go to the status bar line<br>• `off`: no notices |
| `claudeUsageMeter.notify.agentFinished` | `true` | Includes finished agents in notices. |
| `claudeUsageMeter.notify.agentFailed` | `true` | Includes failed agents in notices. |
| `claudeUsageMeter.notify.turnEnded` | `true` | Includes "Claude finished" when a turn ends. |
| `claudeUsageMeter.notify.stepDone` | `true` | Includes ticked checklist steps in notices. |

## Commands

| Command | What it does |
|---|---|
| **Claude: Show Plan Progress** | Opens the Plan tab. |
| **Claude: Show Robot Dashboard** | Opens the Robot tab. |
| **Claude: Show Agent Office** | Opens the Office tab. |

## Where the numbers come from

- **The usage-meter mod for Claude Code** writes `~/.claude/usage-meter/latest.json` after every turn
  (5h and 7d use, context and cost) and keeps 30 days of readings in `history.jsonl`. The usage item
  says *no reading* until the mod is loaded in a session and Claude has replied once.
- **The plan usage endpoint** that Claude Code's `/usage` command reads. It supplies the model-specific
  limits such as Fable. The extension reads it at most once a minute and otherwise every 5 minutes,
  using your Claude Code sign-in from `~/.claude/.credentials.json`.
- **Session transcripts** in `~/.claude/projects/` supply prompts, steps, agents, tokens and plugin
  use. They are read in a background thread so the editor never stalls.
- **The Robot tab** reads Claude Code's list of running sessions in `~/.claude/sessions/` (skipping spare processes
  started ahead of the next tab), the last 256 KB of
  each one's transcript (title, context size, model) and `git status` of each folder a session works in.
  It keeps the titles Claude Code gave the tabs, folder and branch names and counts only (never what you typed), and runs `git status` at most every 30 seconds per
  repository, and only while the tab is visible.
- **The Office tab** reads the same list of sessions, the headers of the repository's agent files (`.claude/agents`), and each
  agent's small record beside its transcript, with the last 128 KB of the transcript while the agent is unfinished, and the last 256 KB of each open tab's transcript for how its agents ended. For the folders
  it reads the rest of today in the transcripts of the tabs shown, once, after the picture is out: backwards to midnight, 64 MB at most. It keeps
  agent names, their short job labels, tool names and times, and counts how many jobs each agent finished today. It lists the repository's `.claude/skills` with the time each `SKILL.md` was changed, without opening it, and keeps the name of the last skill
  an open tab loaded. No prompts, commands, file names or message text. For the question about
  a set of jobs it reads what each agent was asked and its last report.

## Privacy

Your sign-in token is sent only to `api.anthropic.com`, in the same request Claude Code makes for `/usage`.
It is never logged or stored by the extension, and never sent to the Plan tab.

After a set of agent jobs is over, the Office tab sends parts of those jobs and of their reports (12,000 characters at most) to
Claude, through the `claude` command and your own Claude Code sign-in: the same place they came from. The answers are kept for a
week in `~/.claude/usage-meter/huddles/`. When something new happens in one of the repositories with an open tab, the office manager sends the names of
those repositories, the titles of their tabs, and the names and job titles of their agents, the tool each is in and the times the same way; its answers are kept for a week in
`~/.claude/usage-meter/manager/`. Set `claudeUsageMeter.officeHuddlesPerDay` and `claudeUsageMeter.officeManagerPerDay` to `0` to send nothing.

Everything else is read from files on your machine, and nothing is sent anywhere else.

## Troubleshooting

- **The usage item says "no reading".** Start a Claude Code session with the usage-meter mod loaded
  and send one message.
- **A new version does not show.** Run **Developer: Reload Window**.
- **Figures look wrong, or show as zero.** The Plan tab shows a red *Transcript format* note when Claude
  Code changes how it records sessions. Open **Output → Claude Usage Meter** for read times and errors.

## Change it yourself

The source is at <https://github.com/Kapildevv/claude-usage-meter>, the mod for Claude Code at
<https://github.com/Kapildevv/claude-usage-meter-mod>. Nothing has to be built and nothing has to be installed first.

1. Run the tests: `node --test *.test.js office/*.test.js plan/*.test.js robot/*.test.js`
2. Pack it: `npx @vscode/vsce package`
3. Install it: `code --install-extension claude-usage-meter-<version>.vsix`, then **Developer: Reload Window**. Reloading ends Claude Code tabs that
   are running in that window.
