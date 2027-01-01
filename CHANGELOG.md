# Changelog

## 0.17.0

- **Office tab: only agents with something to do are in the office.** They walk in by the gate when they get a job or a meeting starts, and leave after their report and their pay. An agent that
  is done while others of the same set of jobs are still at work waits for them. Everyone else is away; the empty desk keeps the name and the folders, and hovering it tells the last job.
  The top row counts those who work, wait their turn, are in the meeting, and are away.
- **Office tab: a size of its own.** − and + at the top, or Ctrl and the mouse wheel, make it smaller or larger, from 50% to 200%. The editor and the other tabs stay as they are, and the size is
  kept for the next time. A click on the number goes back to 100%.
- The manager's bubble does not break a short word in a narrow window any more ("All cal m.").
- With no Claude Code tab open, the lead does not sit in the CEO's office any more: nobody is in.

## 0.16.1

- **Office tab: closing it works again.** After the tab was closed, the icon in the status bar only said "Webview is disposed" until the window was reloaded, and the closed tab went on
  reading files and asking the manager's and the meetings' questions, within their daily limits. Now everything stops when the tab closes, and the icon opens a new one.
- The **Plan** and **Robot** tabs never had this, and got the same safeguards: should anything go wrong while a tab closes, its icon still opens a new one and nothing goes on behind it.

## 0.16.0

- **Office tab: laptops on the desks** in place of screens on a stand: plain silver, with no maker's mark.

## 0.15.0

- **Office tab: no head of HR any more.** She only showed a green dot while one of the other two was at work. **Salaries** and **Skills** stay, side by side.
- HR's room is a third narrower, so some windows show one row of desks less.

## 0.14.0

- **Office tab: three people in HR's room.** The head of HR, one for the salaries and one for skills, side by side. Salaries does what HR did. The head is at work while either
  of the two is. None of them is an agent, and none is in any count.
- **Office tab: a shelf for your skills.** A book for each skill in the repository's `.claude/skills`, twelve at most, and the number beside them. The one for skills is at work for
  20 seconds when a skill is added or changed, or when an open tab loads one. The same stands in words below the picture. The skill files are never opened.
- **The office manager answers one question of a CEO:** why a job is late. A Claude tab that leads a repository can ask the agent `office-manager` and leave the late agent
  in peace. It says what the files show and gives no orders. The rules file changed: copy `docs/office-manager.md` to `~/.claude/agents/office-manager.md` again.
- The manager's look at the office names the tool an agent has been inside since its last sign of life, so that name goes to Claude with its question too: the name alone, not what
  the tool was given.
- HR's room is wider than before, so some windows show one row of desks more.

## 0.13.0

- **Office tab: a folder for each finished job, not for each agent.** An agent that is woken with more work gets another folder each time it finishes, and keeps
  those it has while it works again. The count is right after a reload too: today's earlier part of each shown tab's record is read once, after the picture is out.
- **Office tab: the manager has a seat**, behind a reception counter at the end of the corridor, and the speech bubble is only as big as its words. It used to
  lie under the doorway of the meeting room.
- **Office tab: the board warns near a limit.** From 80% the time to the reset stands beside the number, as in the status bar; from 90% the row is dark with white
  text. The bars stay blue.
- **Office tab: no names on the way to the coffee machine and back.** They lay over each other. The desk keeps the name.
- **Fixed:** an agent whose end was recorded while its tab was busy could be shown wrongly: one that had failed as still working, and one that was woken
  again as finished.
- **Fixed:** the third line in the manager's bubble was cut in half.

## 0.12.0

- **Office tab: your limits on the wall.** The board in the meeting room shows your 5-hour and your weekly limit as two bars with their numbers, as the status bar
  reads them: nothing new is read for it. The same stands in words below the picture, with when it was read and when each limit resets. The bars are blue at any
  level; how full a limit is, the number tells.
- **Office tab: a folder for each finished job.** A job an agent finished today lies as a folder on its desk: five at most, from the sixth on a number. Counted
  since this computer's midnight, in the tabs that are still open. Below the picture stands the sum, with the jobs of agents that have no desk of their own.
- **Office tab: glass walls.** The CEO's room, the cafeteria and the meeting room have glass towards the corridor, as HR's room has.
- **Office tab: softer shadows** under desks, chairs, tables and people, and below the walls.

## 0.11.0

- **Office tab: work you can see.** Each desk shows what its agent is doing: green text on a small second screen for a command, a page that fills up for
  an edit, a book for reading, a magnifying glass for a search, a hand at the chin before the first tool. Any other tool is work at the computer. It comes from the name of the
  tool alone and uses no tokens.
- **Office tab: day and night.** The sky in the windows and the light in the rooms follow your computer's clock: light from 8:00 to 16:45, dark from 19:30 to 5:15. In
  the evening the light is on over everyone at work, over a CEO who waits for you, and in the rooms that are in use.
- **Office tab: lighter screens on the desks**, nearly white and matte. They were grey, with a green light on the back; the dot on each agent says the same.
- **Fixed:** the light at a helper's desk went on while the helper was still at the gate.
- **Fixed:** while the computer was busy, people could walk up a few steps with their face to you. They now turn at the corner, with the next picture the page draws.

## 0.10.0

- **Office tab: the office manager.** A figure at the end of the corridor watches the tabs and agents of every repository and tells you in a
  speech bubble what needs attention. A tab that waits for you, an agent that did not finish and one that has been silent for 10 minutes are told
  at once and without tokens. When something new happens, Claude (Haiku) is asked what matters most and whether two agents are on the same job:
  about 2,000 tokens, at most once in 5 minutes and 60 times a day over all windows, and only while the tab is visible.
  `claudeUsageMeter.officeManagerPerDay` changes the number, `claudeUsageMeter.officeManager` switches the manager off. It gives no orders.
- **Office tab: instant.** It looks as soon as Claude Code writes something, at most four times a second, instead of every 2 seconds.
- **Office tab: people turn.** Whoever walks up shows their back, whoever walks sideways looks where they go, and standing they face you.
- **Office tab: coffee comes from the machine.** Whoever goes for one walks up to it, waits in line, has a cup made and takes it to their place.
- **Office tab: silver screens** on the desks. The light on the back is green while the agent works.
- **Fixed:** a session file caught while Claude Code was writing it made its tab vanish for a moment.

## 0.9.1

- **Office tab: one CEO, however many tabs are open.** It stands for all of them: a raised hand and an amber "!" while any tab waits for you, a green dot while any works.
  Which tab waits is still named at the top, and hovering the CEO lists them all.
- **Fixed:** in the Office tab the steam of a coffee drifted over the face of whoever drank it. It now fades while the cup is at the mouth.

## 0.9.0

- **Office tab: phones.** Everyone has one, and nobody walks for a talk between two or for the salary any more. Those on one call have
  the same number on their phones and a dotted line between them, in a colour of its own; the lines run between the desks and cross no
  face and no name. On the phone with a CEO there is no line: **CEO** stands beside the agent.
- **Office tab: HR has a small room in the corner** and calls people to pay them. The desks now have the whole width of the floor.
- **Office tab: a huddle when a set of jobs is over**, that is, jobs given out at the same time. Everyone who had one of them meets the CEO. Below the picture stands which jobs
  did not finish.
- **Office tab: the gaps.** For that huddle Claude (Haiku) is asked once what was not done, not tested or left for later, from the jobs
  and their reports. This is the first thing in the tab that uses tokens: about 6,000 for a set of jobs, at most 20 times a day and
  once in five minutes over all windows, and only while the tab is visible. `claudeUsageMeter.officeHuddlesPerDay` changes the number;
  0 switches it off.
- **Office tab: a coffee is drunk, not poured out.** The arm has an elbow now: the cup goes up level, meets the mouth and is tilted only
  there, and everyone drinks at a moment of their own.
- **Fixed:** the cloud of someone in the second row covered the name on the desk before them.

## 0.8.0

- **Office tab: a finer picture.** Shaded people with faces, larger than before; wood, tile and carpet; walls, windows, chairs, a
  sofa and plants, with light and shadow. Still drawn by the page itself: no images and no library.
- **Office tab: a meeting room for everyone.** It is the biggest room, with a long table and a chair for each agent and each
  CEO; a big team gets back rows. When two or more agents of one tab are in it at once, their CEO joins the huddle.
- **Office tab: HR.** Every office has one. After an agent has handed back its report it goes to HR, is paid, and is happy for two
  seconds; nobody else is. A failed or stopped job earns nothing. For show: HR is not an agent and is in no count.
- **Office tab: a dead agent turns red sooner.** One that failed, or that its tab stopped, at the next look. One that vanished
  inside a command after 30 minutes, not 60: of 40,126 real
  commands the slowest answer came after 28.8, waiting included.
- **Office tab: it says so when it cannot read an agent's records**, for example after a Claude Code update changed them.

## 0.7.1

- **Office tab: a dot on everyone.** Green while actively working, red otherwise. Shirts no longer carry the state.
- **Office tab: idle agents sit at their own desks.** Up to four at a time go to the cafeteria for a coffee, one leaving and
  one coming back every minute. That is only for show: Claude Code records no breaks.

## 0.7.0

- **Added: the Office tab** (**Claude: Show Agent Office**, or click the new building icon in the status bar). The agents of
  the repository you have open, drawn as an office:
  - **Work stations:** an agent at work is green and sits at its desk. **Cafeteria:** an idle one is red.
  - **CEO office:** one figure per open Claude Code tab; amber with a raised hand while it waits for you.
  - **Meeting room:** where an agent is given a job and hands back its report.
  - **Gate:** helpers that are not among the repository's own agents (`.claude/agents`) come in and leave here.
  - **A cloud** over two figures means a job, a report or a message just passed between them.
  - Below the picture: who is at work, on what, doing what, and for how long. Another repository: pick it at the top.
- It reads Claude Code's own files every 2 seconds while the tab is visible, and nothing while it is not. No tokens, no
  process started, nothing sent anywhere. It shows agent names, the short job labels Claude gives them and tool names:
  no prompts, commands, file names or message text.
- Turn the icon off with `claudeUsageMeter.officeItem`.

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
