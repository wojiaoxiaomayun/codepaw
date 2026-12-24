<p align="center">
  <img src="public/codepaw.png" alt="" width="88">
</p>

<h1 align="center">CodePaw</h1>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

**CodePaw is a Windows desktop app for running multiple Codex sessions side by side.** While one session runs tests, you can approve a command in another and review a third session’s changes, all in the same window.

[Download for Windows x64](https://github.com/wojiaoxiaomayun/codepaw/releases/latest) · [▶ Watch the 22-second demo (MP4)](docs/media/codepaw-demo.mp4)

![CodePaw’s new session screen with the cat at its laptop above the project picker and prompt box](docs/media/new-session.png)

## Keep track of each session

Tile conversations or group them by project. The preview panel shows which sessions are running, which have finished, and where Codex needs your input. Double-click a session title to focus on it, then press `Esc` to return to the grid.

While Codex is working, press `Ctrl+Enter` to steer the current task or `Enter` to queue a follow-up.

[![Three Codex sessions showing a search test in progress, a command awaiting approval, and a completed documentation edit](docs/media/sessions.png)](docs/media/codepaw-demo.mp4)

## Queue work by project

Run a task from the **Todos** board in a new or existing session. Queued tasks run in order within each project and in parallel across projects. When Codex needs an answer or approval, click the card’s reply button to open the conversation.

![Todos board with a queued task, two running tasks, completed work, and a task waiting for a reply](docs/media/todos.png)

## Review and test changes

Version Control detects Git repositories and SVN working copies. Review side-by-side diffs, generate commit messages, and stage or sync Git changes. For SVN, select changes to commit, update the working copy, and resolve text conflicts using your local `svn.exe`. Only SVN projects need this client. Run tests in the built-in PowerShell terminal and send selected output back to a Codex session for analysis.

![Git diff for project search above the PowerShell terminal showing six passing tests](docs/media/git.png)

## Get started

CodePaw runs on **Windows x64** and requires **WebView2**. Install **Codex** and sign in on the same machine before you start. The app interface is currently in Simplified Chinese.

1. Download and run `CodePaw-Setup.exe` from [GitHub Releases](https://github.com/wojiaoxiaomayun/codepaw/releases/latest).
2. Choose an existing Codex project or click the folder icon beside **项目** (Projects) to add a folder. Adding or removing local projects updates the Codex desktop list. Groups stay in CodePaw.
3. Press `Ctrl+N`, choose the project, and send your first prompt. Use `Ctrl+K` to find an earlier conversation.

[Full user and build guide (Chinese)](docs/guide.zh-CN.md)
