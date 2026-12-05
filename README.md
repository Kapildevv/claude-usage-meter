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

## Privacy

Your sign-in token is sent only to `api.anthropic.com`, in the same request Claude Code makes for `/usage`.
It is never logged or stored by the extension, and never sent to the Plan tab.

Everything else is read from files on your machine, and nothing is sent anywhere else.

## Troubleshooting

- **The usage item says "no reading".** Start a Claude Code session with the usage-meter mod loaded
  and send one message.
- **A new version does not show.** Run **Developer: Reload Window**.
- **Figures look wrong, or show as zero.** The Plan tab shows a red *Transcript format* note when Claude
  Code changes how it records sessions. Open **Output → Claude Usage Meter** for read times and errors.
