# Changelog

## 0.6.1

- **Robot tab: why a tab waits.** A waiting tab now says what it waits on, as Claude Code records it: `Waiting
  (permission prompt)` or `Waiting (question)`, in Needs you, in the tab's row and in the status bar item's hover.
  Any other reason keeps the plain `Waiting` line.
- **Robot tab: spare processes are not tabs.** A process Claude Code starts ahead of the next tab is no longer counted.

## 0.6.0

- **Added: the Robot tab** (**Claude: Show Robot Dashboard**, or click the new status bar item). One page for every
  Claude Code tab open on this computer, in any project and any editor window:
  - **Needs you:** tabs Claude Code marks as waiting (usually a prompt or a question), a tab past 500k tokens, more than 500 files staged
    in a repository (first when it is on `main`/`master`), a folder git cannot read.
  - **Four numbers:** tabs working of tabs open, tabs waiting, the fullest tab, uncommitted files.
  - **Tabs:** one gauge per tab of its context, full at 500k tokens (the hand-over mark), amber from 300k.
  - **Uncommitted files:** per repository, how many files changed and what share is staged.
- **Added: the Robot status bar item** `2/10` (working of open), with a bell and a count when a tab is marked waiting or is
  almost full (the bell never counts repositories). Turn it off with `claudeUsageMeter.robotItem`.
- The Robot tab only reads. It shows the titles Claude Code gave the tabs, folder and branch names and counts: no file names,
  commands or message text, and never what you typed.

## 0.5.3

- **Fixed:** two errors that showed under the extension's Features tab (Runtime Status):
  - *Webview is disposed*: the Plan tab tried to update after you closed it, or while the window reloaded.
  - *Channel has been closed*: on every window reload, the stopped background reader was reported
    as a crash into an output channel that had already closed.
- **Added:** this README (the Details tab) and this changelog.

## 0.5.2

- **Changed:** notices no longer stack. Everything one update brings is one line, shown by default in
  the status bar, where the next notice replaces it.
- **Added:** `claudeUsageMeter.notify.style` setting: `statusBar`, `popup` (one at a time) or `off`.

## 0.5.1

- **Changed:** the Steps tab shows the 5 newest steps; older ones fold away. A checklist shows the
  5 steps around the one being worked on.
- **Changed:** tab order is Prompts, Steps, Plugins, then Agents. Prompts opens first.

## 0.5.0

- **Changed:** the status bar shows `5h 12% · 7d 36%`.
  - Reset times appear only from 80%.
  - Model-specific limits appear only from 50%, or when highest.
  - Colour changes from 70%.
- **Changed:** the step item is a spinner or tick with the plan position and agent count.
- **Changed:** the hovers are tables with coloured bars.
- **Changed:** the Plan tab has a limits card, 4 key figures, one tab of detail at a time, a shorter
  Plugins table, and the explanations folded away.
- **Added:** the extension icon.

## 0.4.0 and earlier

- Status bar usage item.
- **Plan Progress tab:** steps from checklists or progress notes, prompts, agents and their timeline,
  plugin cost and unused plugins across sessions, live sessions, and markdown export.
- **Notices:** for agents, steps and turns.
