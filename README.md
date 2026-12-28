<p align="center">
  <img src="public/codepaw.png" alt="" width="88">
</p>

<h1 align="center">CodePaw</h1>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

**CodePaw is a Windows app for working in multiple Codex sessions side by side.** Compare search benchmarks in one project, approve a test command in another, and open a PDF from a third conversation.

**[Download for Windows x64](https://github.com/wojiaoxiaomayun/codepaw/releases/latest/download/CodePaw-Setup.exe)** · [Demo (27s)](docs/media/codepaw-demo.mp4) · [Release&nbsp;notes](https://github.com/wojiaoxiaomayun/codepaw/releases/latest) · [Guide&nbsp;(中文)](docs/guide.zh-CN.md)

[![Three tiled Codex sessions with search benchmarks, a test command awaiting approval, and a PDF ready to open. Click to watch the demo](docs/media/sessions.png)](docs/media/codepaw-demo.mp4)

## Start your first session

CodePaw requires **Windows x64** and **WebView2**. Install **Codex** and sign in on the same PC. The interface is in Simplified Chinese. The screenshots and demo use English sample conversations.

1. Run `CodePaw-Setup.exe`. The installer asks where to install the app and where to store your data. Keep the defaults or choose a separate empty folder for your data.
2. Choose a project on the home screen or click the folder icon next to **项目** (Projects) in the sidebar. CodePaw syncs the local project list with Codex.
3. Describe the task and press `Enter`. Type `@` to reference a project file, an earlier conversation, or a saved resource. Type `$` to select a skill.

![A search performance prompt for the feature/search branch of Atlas, with recent conversations below](docs/media/new-session.png)

## Follow several projects at once

New sessions open side by side. You can also group them by project. Double-click a title to focus on one session and press `Esc` to return. Click **−** to minimize a session to the Dock on the right while Codex keeps working. Hover over its dot to preview progress or click to restore it. The grid button opens an overview of all sessions.

| Action | Shortcut |
| --- | --- |
| Start a session | `Ctrl+N` |
| Ask a quick question in a separate folder | `Ctrl+Shift+N` |
| Find and resume a conversation | `Ctrl+K` |
| Add instructions to the current task | `Ctrl+Enter` |
| Queue a follow-up | `Enter` while Codex is working |

### Work with links

- Click the pencil beside a pasted URL to edit it. Press `Enter` to save or `Esc` to cancel.
- Click a file link in a reply to open it according to **设置 → 文件打开规则** (Settings → File opening rules). For files outside the project, use an absolute path with a drive letter, such as `D:/Reports/results.xlsx`.
- Click a `codex://threads/` link to return to the original conversation.

## Save review instructions as a role

Create a **UI reviewer** role under **角色** (Roles). Set the interface guidelines and accessibility checklist to **始终使用** (Always use). Keep the project glossary, component catalog, and review template available **按需读取** (On demand). Click **预览** (Preview) to check what Codex will receive. You can use the same role in a conversation, a Todo, or a scheduled task.

Use **资源库** (Library) to save Markdown documents, prompts, and skills. You can also configure MCP servers and choose which tools Codex can use. Select the built-in `$codepaw` skill in a chat to create Todos, change schedules, or check results. By default, CodePaw asks for confirmation before making changes.

![The UI reviewer role with required review criteria, on-demand references, and the resource library on the right](docs/media/roles.png)

## Queue one-off work in Todos

Write a Todo, pick a project, and choose a new or existing conversation. Click **执行** (Run) to add it to the queue. Todos run in order within a project and in parallel across projects. Todos and scheduled tasks share a limit of three concurrent runs by default. You can adjust it from 1 to 8.

When Codex asks a question or needs approval, the card moves to **待回复** (Awaiting reply). Click **去回复** (Reply) to open the conversation. Pausing the queue lets active tasks finish. After a disconnect or restart, click **继续队列** (Resume queue) to continue.

![The Todos board with pending, running, completed, and waiting cards, plus the queue count and concurrency limit](docs/media/todos.png)

## Schedule recurring work

For a weekly report, open **任务** (Tasks), select the projects whose conversations Codex can read, and attach a report template. Schedule it for Fridays at 5 PM. Check the time zone and the next run before saving.

Each run saves a snapshot of its inputs, the conversation, and any output files. Open a past report to ask a follow-up, or enable structured results to compare repeated checks. **CodePaw must be running and connected to Codex at the scheduled time.** You can leave it in the system tray.

![Scheduled tasks including a weekly project recap, daily build check, and documentation link check, with recent results and upcoming runs](docs/media/tasks.png)

## Review changes before committing

Open **版本控制** (Version Control) to compare files side by side, generate a commit message, and choose what to commit. Stage and sync changes with Git, or update an SVN working copy and resolve text conflicts. Install the command-line client for your project, either `git` or `svn.exe`.

Run tests in the built-in PowerShell terminal and send selected output to Codex for analysis. Click **端口** (Ports) in the top bar to see local services started by Codex or the terminal.

![A side-by-side Git diff of the staged search index changes above a PowerShell terminal showing 16 passing tests](docs/media/git.png)

## Upgrade, move, and back up your data

- **Upgrading or reinstalling** — Quit CodePaw from the system tray first. Keep your current data folder to pick up where you left off. If you choose a new folder in the installer, CodePaw copies your data on the next launch and keeps the original folder.
- **Moving to another drive** — Open **设置 → 备份与迁移 → 更改目录** (Settings → Backup and migration → Change folder). Choose an empty folder, check the paths, then click **重启并迁移** (Restart and migrate).
- **Moving to another PC** — Use **备份与迁移** to export resources, roles, and skills. Preview and merge the archive on the new PC. The ZIP file is unencrypted, so check it for sensitive information before sharing.
- **Backing up the whole workspace** — Quit CodePaw and copy the workspace, configuration folder, and any external task folders. See the [backup guide (Chinese)](docs/guide.zh-CN.md#首次升级与备份).

[User guide](docs/guide.zh-CN.md) · [Build from source](docs/guide.zh-CN.md#从源码构建) · [Testing](docs/guide.zh-CN.md#验证) (all in Chinese) · [Report an issue](https://github.com/wojiaoxiaomayun/codepaw/issues)
