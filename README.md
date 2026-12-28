<p align="center">
  <img src="public/codepaw.png" alt="" width="88">
</p>

<h1 align="center">CodePaw</h1>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

**CodePaw brings Codex sessions, project queues, and scheduled tasks into one Windows desktop app.** Run tests in one session, approve a command in another, and review a Git or SVN diff without switching windows. Save the instructions you reuse and schedule work like a weekly project report.

[Download for Windows x64](https://github.com/wojiaoxiaomayun/codepaw/releases/latest) · [What’s new in v0.4.6 (中文)](docs/releases/v0.4.6.md) · [▶ Watch the 22-second demo (MP4)](docs/media/codepaw-demo.mp4)

![CodePaw’s new session screen with the cat at its laptop above the project picker and prompt box](docs/media/new-session.png)

## Keep track of each session

Tile conversations or group them by project. Double-click a session title to focus on it, then press `Esc` to return to the grid. Each tick in the Dock on the right represents a session. Colors indicate status, and thin lines separate projects. Hover or use the up and down arrow keys to preview the project and latest exchange. Click or press Enter to open the session.

Click the minus button in a session’s header to minimize it to the Dock. The remaining tiles reflow. Click the dot to restore the session. By default, minimized sessions stay in the Dock across restarts.

Click the Dock’s grid button to see all sessions in board order or grouped by project. The overview remembers your choice independently of the board layout.

Below the grid button, click the layout icon to switch between tiles and project groups. When a session is maximized, the same button restores the previous layout. With three sessions, you can also switch to three equal columns. The bottom button hides or restores execution details and reasoning summaries.

While Codex is working, press `Ctrl+Enter` to steer the current task or `Enter` to queue a follow-up.

CodePaw follows the local project list in Codex. Add or remove a folder in either app and keep your own groups in CodePaw. Removing a project keeps its files and conversations. For a quick question outside a project, press `Ctrl+Shift+N` to start a temporary session in a separate folder.

[![Three Codex sessions showing a search test in progress, a command awaiting approval, and a completed documentation edit](docs/media/sessions.png)](docs/media/codepaw-demo.mp4)

## Queue work by project

Run a task from the **Todos** board in a new or existing session. Queued tasks run in order within each project and in parallel across projects. When Codex needs an answer or approval, click the card’s reply button to open the conversation.

![Todos board with a queued task, two running tasks, completed work, and a task waiting for a reply](docs/media/todos.png)

## Turn a recurring request into a task

For a Friday report, choose which projects’ conversations the task can read, set a weekly schedule, and pick the time zone in Settings. Each run keeps its own inputs, conversation, and output files. Open a past report to ask a follow-up or compare structured results across runs. Scheduling works while CodePaw is running and connected to Codex, including in the system tray.

- **Reuse context** by typing `@` to attach a resource or `$` to select a skill. Templates can ask for dates, options, or other resources before a run.
- **Choose tools** by enabling individual MCP services and limiting which tools a session or task can use.
- **Manage work from chat** by selecting the built-in `$codepaw` skill. Ask it to create a Todo or schedule a task. By default, CodePaw asks for confirmation before sensitive actions.

## Review and test changes

Version Control detects Git repositories and SVN working copies. Review side-by-side diffs, generate commit messages, and stage or sync Git changes. For SVN, select changes to commit, update the working copy, and resolve text conflicts using your local `svn.exe`. Only SVN projects need this client. Run tests in the built-in PowerShell terminal and send selected output back to a Codex session for analysis.

![Git diff for project search above the PowerShell terminal showing six passing tests](docs/media/git.png)

## Get started

CodePaw runs on **Windows x64** and requires **WebView2**. Install **Codex** and sign in on the same machine before you start. The app interface is currently in Simplified Chinese.

1. Download and run `CodePaw-Setup.exe` from [GitHub Releases](https://github.com/wojiaoxiaomayun/codepaw/releases/latest).
2. Choose an existing Codex project or click the folder icon beside **项目** (Projects) to add a folder.
3. Press `Ctrl+N`, choose the project, and send your first prompt. Use `Ctrl+K` to find an earlier conversation.

**Before upgrading, exit all older windows and the tray app.** On first launch, CodePaw imports legacy Todos, project groups, project commands, conversation pins and favorites, preferences, recent resources, and workspace snapshots into SQLite. Attachments for Todos, drafts, and queued messages live in the workspace’s `attachments` directory. Review the import before resuming queues and avoid switching between old and new versions.

[Full user and build guide (Chinese)](docs/guide.zh-CN.md) · [Migration and backups (Chinese)](docs/guide.zh-CN.md#首次升级与备份)
